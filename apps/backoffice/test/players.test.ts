import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import pg from "pg";
import { createAdminServer } from "../src/admin-api.ts";
import { PgAuditLog } from "../src/audit-pg.ts";
import { hasPermission } from "../src/rbac.ts";
import { AdminStore } from "../src/store.ts";
import { PgPlayerDirectory } from "../src/players.ts";
import { createPublicServer } from "../../api-gateway/src/public-api.ts";

const TOKEN = "internal-admin-token";
const databaseUrl = process.env.DATABASE_URL;

async function listen(server: ReturnType<typeof createServer>): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected TCP address");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}

function adminHeaders(userId: string): Record<string, string> {
  return {
    authorization: `Bearer ${TOKEN}`,
    "content-type": "application/json",
    "x-admin-user-id": userId
  };
}

test("player admin permissions follow the four roles", () => {
  assert.equal(hasPermission("SUPER_ADMIN", "player.coins.adjust"), true);
  assert.equal(hasPermission("CSKH", "player.read"), true);
  assert.equal(hasPermission("CSKH", "player.lock"), true);
  assert.equal(hasPermission("CSKH", "player.coins.adjust"), false);
  assert.equal(hasPermission("RISK_ANALYST", "player.read"), true);
  assert.equal(hasPermission("RISK_ANALYST", "player.lock"), false);
  assert.equal(hasPermission("OPERATOR", "player.coins.adjust"), false);
});

test("public player API does not mount player-admin routes", async () => {
  const server = createPublicServer();
  const { url, close } = await listen(server);
  try {
    const search = await fetch(`${url}/admin/players?username=anyone`);
    assert.equal(search.status, 404);
    const coins = await fetch(`${url}/admin/players/00000000-0000-0000-0000-000000000001/coins`, {
      method: "POST"
    });
    assert.equal(coins.status, 404);
    const ledger = await fetch(`${url}/admin/players/00000000-0000-0000-0000-000000000001/ledger`);
    assert.equal(ledger.status, 404);
  } finally {
    await close();
  }
});

test("admin can search, lock, unlock, read empty history, and adjust xu", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for player admin tests");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const actorInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`sa${suffix}`.slice(0, 32), "Super Admin"]
  );
  const cskhInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`cs${suffix}`.slice(0, 32), "Support"]
  );
  const playerInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`pl${suffix}`.slice(0, 32), "Player"]
  );
  const actorId = actorInsert.rows[0]?.id;
  const cskhId = cskhInsert.rows[0]?.id;
  const playerId = playerInsert.rows[0]?.id;
  assert.ok(actorId && cskhId && playerId);

  const playerUsername = `pl${suffix}`.slice(0, 32);
  const sessionIp = "203.0.113.40";
  await pool.query(
    `INSERT INTO casino.wallets (user_id, available_balance, locked_balance) VALUES ($1, 0, 0)`,
    [playerId]
  );
  await pool.query(
    `INSERT INTO casino.ledger_accounts (account_type, owner_user_id)
     VALUES ('AVAILABLE', $1), ('LOCKED', $1)`,
    [playerId]
  );
  const sessionInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.sessions (user_id, refresh_token_hash, ip, expires_at)
     VALUES ($1, $2, $3::inet, now() + interval '1 day')
     RETURNING id`,
    [playerId, createHash("sha256").update(`session-${playerId}`).digest("hex"), sessionIp]
  );
  const sessionId = sessionInsert.rows[0]?.id;
  assert.ok(sessionId);

  const audit = new PgAuditLog(pool);
  const store = new AdminStore(audit, new PgPlayerDirectory(pool, audit));
  store.seedRole(actorId, "SUPER_ADMIN");
  store.seedRole(cskhId, "CSKH");
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);

  try {
    const byId = await fetch(`${admin.url}/admin/players?id=${playerId}`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(byId.status, 200);
    const byIdBody = (await byId.json()) as { players: Array<{ id: string; username: string }> };
    assert.equal(byIdBody.players[0]?.id, playerId);

    const byName = await fetch(
      `${admin.url}/admin/players?username=${encodeURIComponent(playerUsername)}`,
      { headers: adminHeaders(cskhId) }
    );
    assert.equal(byName.status, 200);
    const byNameBody = (await byName.json()) as { players: Array<{ id: string }> };
    assert.equal(byNameBody.players[0]?.id, playerId);

    const byIp = await fetch(`${admin.url}/admin/players?ip=${encodeURIComponent(sessionIp)}`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(byIp.status, 200);
    const byIpBody = (await byIp.json()) as { players: Array<{ id: string }> };
    assert.equal(
      byIpBody.players.some((player) => player.id === playerId),
      true
    );

    const history = await fetch(`${admin.url}/admin/players/${playerId}/history`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(history.status, 200);
    const historyBody = (await history.json()) as { rounds: unknown[]; note: string | null };
    assert.deepEqual(historyBody.rounds, []);
    assert.match(historyBody.note ?? "", /No game rounds/);

    const emptyLedger = await fetch(`${admin.url}/admin/players/${playerId}/ledger`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(emptyLedger.status, 200);
    const emptyLedgerBody = (await emptyLedger.json()) as {
      currency: string;
      journals: unknown[];
      note: string | null;
      wallet: { available: string } | null;
    };
    assert.equal(emptyLedgerBody.currency, "xu");
    assert.deepEqual(emptyLedgerBody.journals, []);
    assert.match(emptyLedgerBody.note ?? "", /No ledger journals/);
    assert.equal(emptyLedgerBody.wallet?.available, "0");

    const filteredOut = await fetch(
      `${admin.url}/admin/players?username=${encodeURIComponent(playerUsername)}&status=locked`,
      { headers: adminHeaders(cskhId) }
    );
    assert.equal(filteredOut.status, 200);
    const filteredOutBody = (await filteredOut.json()) as { players: unknown[] };
    assert.equal(filteredOutBody.players.length, 0);

    const filteredIn = await fetch(
      `${admin.url}/admin/players?username=${encodeURIComponent(playerUsername)}&status=active&minAvailable=0`,
      { headers: adminHeaders(cskhId) }
    );
    assert.equal(filteredIn.status, 200);
    const filteredInBody = (await filteredIn.json()) as { players: Array<{ id: string }> };
    assert.equal(filteredInBody.players[0]?.id, playerId);

    const locked = await fetch(`${admin.url}/admin/players/${playerId}/lock`, {
      method: "POST",
      headers: adminHeaders(cskhId),
      body: JSON.stringify({ reason: "fraud review" })
    });
    assert.equal(locked.status, 200);
    const lockedBody = (await locked.json()) as { status: string };
    assert.equal(lockedBody.status, "locked");

    const sessionRow = await pool.query<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM casino.sessions WHERE id = $1`,
      [sessionId]
    );
    assert.ok(sessionRow.rows[0]?.revoked_at);

    const live = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM casino.sessions
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [playerId]
    );
    assert.equal(live.rows[0]?.n, "0");

    const cskhCoins = await fetch(`${admin.url}/admin/players/${playerId}/coins`, {
      method: "POST",
      headers: adminHeaders(cskhId),
      body: JSON.stringify({
        direction: "credit",
        amount: 50,
        reason: "support",
        idempotencyKey: `admin:coins:${playerId}:cskh`
      })
    });
    assert.equal(cskhCoins.status, 403);

    const credited = await fetch(`${admin.url}/admin/players/${playerId}/coins`, {
      method: "POST",
      headers: {
        ...adminHeaders(actorId),
        "idempotency-key": `admin:coins:${playerId}:1`
      },
      body: JSON.stringify({
        direction: "credit",
        amount: 80,
        reason: "manual grant",
        currency: "xu"
      })
    });
    if (credited.status !== 200) {
      assert.fail(`coin adjust failed: ${credited.status} ${await credited.text()}`);
    }
    const creditedBody = (await credited.json()) as {
      replayed: boolean;
      player: { wallet: { available: string } };
      journalId: string;
    };
    assert.equal(creditedBody.replayed, false);
    assert.equal(creditedBody.player.wallet.available, "80");

    const filledLedger = await fetch(`${admin.url}/admin/players/${playerId}/ledger`, {
      headers: adminHeaders(actorId)
    });
    assert.equal(filledLedger.status, 200);
    const filledLedgerBody = (await filledLedger.json()) as {
      journals: Array<{ journalId: string; operation: string; entries: Array<{ amount: string }> }>;
      note: string | null;
    };
    assert.equal(filledLedgerBody.note, null);
    assert.equal(filledLedgerBody.journals[0]?.journalId, creditedBody.journalId);
    assert.equal(filledLedgerBody.journals[0]?.operation, "ADMIN_ADJUST");
    assert.equal(
      filledLedgerBody.journals[0]?.entries.some((entry) => entry.amount === "80"),
      true
    );

    const replay = await fetch(`${admin.url}/admin/players/${playerId}/coins`, {
      method: "POST",
      headers: adminHeaders(actorId),
      body: JSON.stringify({
        direction: "credit",
        amount: 80,
        reason: "manual grant",
        idempotencyKey: `admin:coins:${playerId}:1`
      })
    });
    assert.equal(replay.status, 200);
    const replayBody = (await replay.json()) as {
      replayed: boolean;
      journalId: string;
      player: { wallet: { available: string } };
    };
    assert.equal(replayBody.replayed, true);
    assert.equal(replayBody.journalId, creditedBody.journalId);
    assert.equal(replayBody.player.wallet.available, "80");

    const cash = await fetch(`${admin.url}/admin/players/${playerId}/coins`, {
      method: "POST",
      headers: adminHeaders(actorId),
      body: JSON.stringify({
        direction: "credit",
        amount: 10,
        reason: "bad currency",
        currency: "usd",
        idempotencyKey: `admin:coins:${playerId}:usd`
      })
    });
    assert.equal(cash.status, 400);

    const unlocked = await fetch(`${admin.url}/admin/players/${playerId}/unlock`, {
      method: "POST",
      headers: adminHeaders(cskhId),
      body: JSON.stringify({ reason: "cleared" })
    });
    assert.equal(unlocked.status, 200);
    const unlockedBody = (await unlocked.json()) as { status: string };
    assert.equal(unlockedBody.status, "active");

    const auditRows = await pool.query<{
      action: string;
      before_value: { status?: string; player?: { status?: string }; available?: string | null };
      after_value: { status?: string; available?: string | null; journalId?: string };
    }>(
      `SELECT action, before_value, after_value
         FROM casino.admin_audit_log
        WHERE resource_id = $1
        ORDER BY created_at ASC, id ASC`,
      [playerId]
    );
    const actions = auditRows.rows.map((row) => row.action);
    assert.deepEqual(actions, [
      "player.lock",
      "player.coins.adjust",
      "player.coins.adjust",
      "player.unlock"
    ]);
    assert.equal(auditRows.rows[0]?.before_value.player?.status, "active");
    assert.equal(auditRows.rows[0]?.after_value.status, "locked");
    assert.equal(auditRows.rows[1]?.before_value.available, "0");
    assert.equal(auditRows.rows[1]?.after_value.available, "80");
    assert.equal(auditRows.rows[1]?.after_value.journalId, creditedBody.journalId);
    assert.equal(auditRows.rows[3]?.before_value.player?.status, "locked");
    assert.equal(auditRows.rows[3]?.after_value.status, "active");
  } finally {
    await admin.close();
    await pool.query(`DELETE FROM casino.admin_audit_log WHERE resource_id = $1`, [playerId]);
    await pool.query(`DELETE FROM casino.ledger_idempotency WHERE idempotency_key LIKE $1`, [
      `admin:coins:${playerId}:%`
    ]);
    await pool.query(
      `DELETE FROM casino.ledger_entries
        WHERE journal_id IN (
          SELECT id FROM casino.ledger_journals WHERE business_ref LIKE $1
        )`,
      [`admin-adjust:${playerId}:%`]
    );
    await pool.query(`DELETE FROM casino.ledger_journals WHERE business_ref LIKE $1`, [
      `admin-adjust:${playerId}:%`
    ]);
    await pool.query(`DELETE FROM casino.sessions WHERE user_id = $1`, [playerId]);
    await pool.query(`DELETE FROM casino.ledger_accounts WHERE owner_user_id = $1`, [playerId]);
    await pool.query(`DELETE FROM casino.wallets WHERE user_id = $1`, [playerId]);
    await pool.query(`DELETE FROM casino.users WHERE id = ANY($1::uuid[])`, [
      [actorId, cskhId, playerId]
    ]);
    await pool.end();
  }
});
