import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { PgLottoResultStore, generatePrizeBoard, prizeCount } from "@casino/shared";
import pg from "pg";
import { createAdminServer } from "../src/admin-api.ts";
import { LottoAdminService } from "../src/lotto-admin.ts";
import { AdminStore } from "../src/store.ts";

const databaseUrl = process.env.DATABASE_URL;
const TOKEN = "internal-admin-token";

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

function headers(userId: string): Record<string, string> {
  return {
    authorization: `Bearer ${TOKEN}`,
    "content-type": "application/json",
    "x-admin-user-id": userId
  };
}

async function insertAdmin(
  pool: pg.Pool,
  username: string,
  role: "OPERATOR" | "CSKH" | "RISK_ANALYST" | "SUPER_ADMIN"
): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [username, username]
  );
  const id = inserted.rows[0]?.id;
  assert.ok(id);
  await pool.query(`INSERT INTO casino.admin_roles (user_id, role) VALUES ($1, $2)`, [id, role]);
  return id;
}

test("fast draw and admin approve persist in casino.lotto_results across restart", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for lotto result persistence");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const opsId = await insertAdmin(pool, `ops_${suffix}`, "OPERATOR");
  const cskhId = await insertAdmin(pool, `csk_${suffix}`, "CSKH");
  const riskId = await insertAdmin(pool, `rsk_${suffix}`, "RISK_ANALYST");
  const periodKey = `persist-${suffix}`;
  const northKey = `2026-12-20-${suffix}`.slice(0, 64);

  const writer = new PgLottoResultStore(pool);
  const drawn = await writer.recordFastDraw({ product: "FAST_1M", periodKey });
  assert.equal(drawn.approvalStatus, "approved");
  assert.equal(prizeCount(drawn.prizes), 27);
  const firstSpecial = drawn.prizes.structure === "NORTH_27" ? drawn.prizes.special : "";

  const redraw = await writer.recordFastDraw({ product: "FAST_1M", periodKey });
  assert.equal(redraw.prizes.structure === "NORTH_27" ? redraw.prizes.special : "", firstSpecial);

  const stored = await pool.query<{ prizes: { special: string }; approval_status: string }>(
    `SELECT prizes, approval_status
       FROM casino.lotto_results
      WHERE product = 'FAST_1M' AND period_key = $1 AND station = 'FAST'`,
    [periodKey]
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0]?.approval_status, "approved");
  assert.equal(stored.rows[0]?.prizes.special, firstSpecial);

  await writer.close();
  await pool.end();

  const restarted = PgLottoResultStore.fromEnv({ DATABASE_URL: databaseUrl });
  const afterRestart = await restarted.get({ product: "FAST_1M", periodKey, station: "FAST" });
  assert.ok(afterRestart);
  assert.equal(afterRestart.approvalStatus, "approved");
  assert.equal(
    afterRestart.prizes.structure === "NORTH_27" ? afterRestart.prizes.special : "",
    firstSpecial
  );
  const secondDraw = await restarted.recordFastDraw({ product: "FAST_1M", periodKey });
  assert.equal(
    secondDraw.prizes.structure === "NORTH_27" ? secondDraw.prizes.special : "",
    firstSpecial
  );

  const store = await AdminStore.fromEnv({ DATABASE_URL: databaseUrl });
  assert.equal((await store.resolvePrincipal(opsId))?.role, "OPERATOR");
  assert.equal((await store.resolvePrincipal(cskhId))?.role, "CSKH");
  const lotto = new LottoAdminService(store, restarted);
  const server = createAdminServer(store, TOKEN, lotto);
  const { url, close } = await listen(server);

  try {
    const listed = await fetch(`${url}/admin/lotto/results?product=FAST_1M&periodKey=${periodKey}`, {
      headers: headers(opsId)
    });
    assert.equal(listed.status, 200);
    const listBody = (await listed.json()) as {
      results: Array<{ approvalStatus: string; prizes: { special: string } }>;
    };
    assert.equal(listBody.results.length, 1);
    assert.equal(listBody.results[0]?.approvalStatus, "approved");
    assert.equal(listBody.results[0]?.prizes.special, firstSpecial);

    const prizes = generatePrizeBoard("NORTH_27");
    const cskhEnter = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers(cskhId),
      body: JSON.stringify({ product: "NORTH", periodKey: northKey, prizes })
    });
    assert.equal(cskhEnter.status, 403);

    const riskEnter = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers(riskId),
      body: JSON.stringify({ product: "NORTH", periodKey: northKey, prizes })
    });
    assert.equal(riskEnter.status, 403);

    const entered = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers(opsId),
      body: JSON.stringify({ product: "NORTH", periodKey: northKey, prizes })
    });
    assert.equal(entered.status, 200);
    const pending = (await entered.json()) as { approvalStatus: string };
    assert.equal(pending.approvalStatus, "pending");

    const approved = await fetch(`${url}/admin/lotto/results/approve`, {
      method: "POST",
      headers: headers(opsId),
      body: JSON.stringify({ product: "NORTH", periodKey: northKey })
    });
    assert.equal(approved.status, 200);
    const approvedBody = (await approved.json()) as { approvalStatus: string };
    assert.equal(approvedBody.approvalStatus, "approved");
  } finally {
    await close();
  }

  await restarted.close();
  const reader = PgLottoResultStore.fromEnv({ DATABASE_URL: databaseUrl });
  const approvedNorth = await reader.get({ product: "NORTH", periodKey: northKey, station: "MB" });
  assert.equal(approvedNorth?.approvalStatus, "approved");
  assert.equal(approvedNorth?.enteredBy, opsId);
  assert.equal(approvedNorth?.approvedBy, opsId);
  await reader.close();

  const cleanup = new pg.Pool({ connectionString: databaseUrl });
  try {
    await cleanup.query(`DELETE FROM casino.lotto_results WHERE period_key = ANY($1::varchar[])`, [
      [periodKey, northKey]
    ]);
    await cleanup.query(`DELETE FROM casino.admin_audit_log WHERE actor_user_id = ANY($1::uuid[])`, [
      [opsId, cskhId, riskId]
    ]);
    await cleanup.query(`DELETE FROM casino.admin_roles WHERE user_id = ANY($1::uuid[])`, [
      [opsId, cskhId, riskId]
    ]);
    await cleanup.query(`DELETE FROM casino.users WHERE id = ANY($1::uuid[])`, [
      [opsId, cskhId, riskId]
    ]);
  } finally {
    await cleanup.end();
  }
});
