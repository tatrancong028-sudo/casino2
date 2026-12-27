import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import pg from "pg";
import { GAME_CODES } from "@casino/shared";
import { createAdminServer } from "../src/admin-api.ts";
import { PgAuditLog } from "../src/audit-pg.ts";
import { PgGameConfig, RedisGameConfigPublisher } from "../src/game-config.ts";
import { AdminStore } from "../src/store.ts";
import { createPublicServer } from "../../api-gateway/src/public-api.ts";

const TOKEN = "internal-admin-token";
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;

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

test("backoffice UI is served internally and names all 9 games", async () => {
  const store = new AdminStore();
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);
  try {
    const page = await fetch(`${admin.url}/games`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Cấu hình 9 game/);
    assert.match(html, /Tỷ lệ thưởng/);
    assert.match(html, /Chế độ bảo trì/);
    assert.match(html, /Hạn mức bàn/);
    assert.match(html, /không đổi thành tiền thật/i);
    const script = await fetch(`${admin.url}/games/app.js`);
    assert.equal(script.status, 200);
    const js = await script.text();
    for (const code of GAME_CODES) {
      assert.match(js, new RegExp(code));
    }
    const denied = await fetch(`${admin.url}/admin/games`);
    assert.equal(denied.status, 401);
  } finally {
    await admin.close();
  }
});

test("player API does not serve the backoffice UI or admin game routes", async () => {
  const server = createPublicServer();
  const pub = await listen(server);
  try {
    const page = await fetch(`${pub.url}/`);
    assert.equal(page.status, 404);
    const games = await fetch(`${pub.url}/admin/games`);
    assert.equal(games.status, 404);
  } finally {
    await pub.close();
  }
});

test("each of 9 games can stage limits, payout, and maintenance independently", async (t) => {
  if (!databaseUrl || !redisUrl) {
    t.skip("DATABASE_URL and REDIS_URL are required for game config UI tests");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const actorInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`ui${suffix}`.slice(0, 32), "UI Operator"]
  );
  const actorId = actorInsert.rows[0]?.id;
  assert.ok(actorId);
  await pool.query(`INSERT INTO casino.admin_roles (user_id, role) VALUES ($1, 'OPERATOR')`, [actorId]);

  const audit = new PgAuditLog(pool);
  const publisher = new RedisGameConfigPublisher(redisUrl);
  const store = new AdminStore(audit, null, pool, new PgGameConfig(pool, audit, publisher));
  await store.loadRoles();
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);

  try {
    const listed = await fetch(`${admin.url}/admin/games`, { headers: adminHeaders(actorId) });
    assert.equal(listed.status, 200);
    const listedBody = (await listed.json()) as { games: Array<{ gameCode: string }> };
    assert.equal(listedBody.games.length, 9);

    for (const [index, code] of GAME_CODES.entries()) {
      const patched = await fetch(`${admin.url}/admin/games/${code}`, {
        method: "PATCH",
        headers: adminHeaders(actorId),
        body: JSON.stringify({
          maintenance: index % 2 === 0,
          limits: { minStakeXu: 10 + index, maxStakeXu: 1_000 + index * 10 },
          payouts: { rewardBps: 10_000 + index * 100 },
          fees: { feeBps: 50 + index },
          unit: "xu"
        })
      });
      if (patched.status !== 200) {
        assert.fail(`patch ${code} failed: ${patched.status} ${await patched.text()}`);
      }
      const body = (await patched.json()) as {
        pendingVersion: number | null;
        pending: {
          maintenance: boolean;
          limits: { minStakeXu: number };
          payouts: { rewardBps: number };
        } | null;
      };
      assert.ok(body.pendingVersion);
      assert.equal(body.pending?.maintenance, index % 2 === 0);
      assert.equal(body.pending?.limits.minStakeXu, 10 + index);
      assert.equal(body.pending?.payouts.rewardBps, 10_000 + index * 100);
    }

    const slot = await fetch(`${admin.url}/admin/games/slot`, { headers: adminHeaders(actorId) });
    const slotBody = (await slot.json()) as {
      pending: { limits: { minStakeXu: number }; payouts: { rewardBps: number } };
    };
    const tai = await fetch(`${admin.url}/admin/games/tai-xiu`, { headers: adminHeaders(actorId) });
    const taiBody = (await tai.json()) as {
      pending: { limits: { minStakeXu: number }; payouts: { rewardBps: number } };
    };
    assert.notEqual(slotBody.pending.limits.minStakeXu, taiBody.pending.limits.minStakeXu);
    assert.notEqual(slotBody.pending.payouts.rewardBps, taiBody.pending.payouts.rewardBps);

    const cash = await fetch(`${admin.url}/admin/games/poker`, {
      method: "PATCH",
      headers: adminHeaders(actorId),
      body: JSON.stringify({ rewardBps: 20_000, currency: "usd" })
    });
    assert.equal(cash.status, 400);
  } finally {
    await admin.close();
    await publisher.close();
    for (const code of GAME_CODES) {
      await pool.query(`DELETE FROM casino.game_config_versions WHERE game_code = $1 AND version > 1`, [
        code
      ]);
      await pool.query(
        `UPDATE casino.game_config_versions
            SET status = 'published', published_at = COALESCE(published_at, now()),
                enabled = true, maintenance = false, min_stake_xu = 1, max_stake_xu = 100000,
                fee_bps = 0, reward_bps = 10000
          WHERE game_code = $1 AND version = 1`,
        [code]
      );
      await pool.query(
        `UPDATE casino.game_configs
            SET enabled = true, maintenance = false, min_stake_xu = 1, max_stake_xu = 100000,
                fee_bps = 0, reward_bps = 10000, published_version = 1, pending_version = NULL
          WHERE game_code = $1`,
        [code]
      );
    }
    await pool.query(`DELETE FROM casino.admin_audit_log WHERE actor_user_id = $1`, [actorId]);
    await pool.query(`DELETE FROM casino.admin_roles WHERE user_id = $1`, [actorId]);
    await pool.query(`DELETE FROM casino.users WHERE id = $1`, [actorId]);
    await pool.end();
  }
});
