import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import pg from "pg";
import { createClient } from "redis";
import { gameConfigRedisKey } from "@casino/shared";
import { createAdminServer } from "../src/admin-api.ts";
import { PgAuditLog } from "../src/audit-pg.ts";
import { PgGameConfig, RedisGameConfigPublisher } from "../src/game-config.ts";
import { hasPermission } from "../src/rbac.ts";
import { AdminStore } from "../src/store.ts";
import { createPublicServer } from "../../api-gateway/src/public-api.ts";
import { GameConfigHotReload } from "../../game-workers/src/game-config.ts";

const TOKEN = "internal-admin-token";
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const GAME = "tai-xiu";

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

async function resetGame(pool: pg.Pool, redis: ReturnType<typeof createClient>): Promise<void> {
  await pool.query(`DELETE FROM casino.game_config_versions WHERE game_code = $1 AND version > 1`, [
    GAME
  ]);
  await pool.query(
    `UPDATE casino.game_config_versions
        SET status = 'published', published_at = COALESCE(published_at, now())
      WHERE game_code = $1 AND version = 1`,
    [GAME]
  );
  await pool.query(
    `UPDATE casino.game_configs
        SET enabled = true,
            maintenance = false,
            min_stake_xu = 1,
            max_stake_xu = 100000,
            fee_bps = 0,
            reward_bps = 10000,
            published_version = 1,
            pending_version = NULL,
            updated_at = now()
      WHERE game_code = $1`,
    [GAME]
  );
  await redis.del(gameConfigRedisKey(GAME));
}

test("game config write permission stays with SUPER_ADMIN and OPERATOR", () => {
  assert.equal(hasPermission("SUPER_ADMIN", "game.config.write"), true);
  assert.equal(hasPermission("OPERATOR", "game.config.write"), true);
  assert.equal(hasPermission("CSKH", "game.config.read"), true);
  assert.equal(hasPermission("CSKH", "game.config.write"), false);
  assert.equal(hasPermission("RISK_ANALYST", "game.config.write"), false);
});

test("public player API does not mount game-config admin routes", async () => {
  const server = createPublicServer();
  const { url, close } = await listen(server);
  try {
    const list = await fetch(`${url}/admin/games`);
    assert.equal(list.status, 404);
    const patch = await fetch(`${url}/admin/games/${GAME}`, { method: "PATCH" });
    assert.equal(patch.status, 404);
    const reload = await fetch(`${url}/admin/games/${GAME}/reload`, { method: "POST" });
    assert.equal(reload.status, 404);
  } finally {
    await close();
  }
});

test("admin can version, review, roll back before reload, then publish Redis", async (t) => {
  if (!databaseUrl || !redisUrl) {
    t.skip("DATABASE_URL and REDIS_URL are required for game config tests");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  const suffix = `${Date.now()}`.slice(-8);
  const actorInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`gc${suffix}`.slice(0, 32), "Game Operator"]
  );
  const cskhInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`gs${suffix}`.slice(0, 32), "Support"]
  );
  const actorId = actorInsert.rows[0]?.id;
  const cskhId = cskhInsert.rows[0]?.id;
  assert.ok(actorId && cskhId);

  const audit = new PgAuditLog(pool);
  const publisher = new RedisGameConfigPublisher(redisUrl);
  const store = new AdminStore(audit, null, undefined, new PgGameConfig(pool, audit, publisher));
  store.seedRole(actorId, "OPERATOR");
  store.seedRole(cskhId, "CSKH");
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);
  const worker = new GameConfigHotReload();

  try {
    await resetGame(pool, redis);
    await worker.start(redisUrl);

    const listed = await fetch(`${admin.url}/admin/games`, { headers: adminHeaders(cskhId) });
    assert.equal(listed.status, 200);
    const listedBody = (await listed.json()) as { games: Array<{ gameCode: string }> };
    assert.equal(listedBody.games.length, 9);

    const denied = await fetch(`${admin.url}/admin/games/${GAME}`, {
      method: "PATCH",
      headers: adminHeaders(cskhId),
      body: JSON.stringify({ enabled: false, maintenance: true })
    });
    assert.equal(denied.status, 403);
    const afterDenied = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM casino.game_config_versions WHERE game_code = $1`,
      [GAME]
    );
    assert.equal(afterDenied.rows[0]?.n, "1");
    const deniedAudit = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM casino.admin_audit_log WHERE actor_user_id = $1`,
      [cskhId]
    );
    assert.equal(deniedAudit.rows[0]?.n, "0");

    const cash = await fetch(`${admin.url}/admin/games/${GAME}`, {
      method: "PATCH",
      headers: adminHeaders(actorId),
      body: JSON.stringify({ feeBps: 200, currency: "usd" })
    });
    assert.equal(cash.status, 400);

    const patched = await fetch(`${admin.url}/admin/games/${GAME}`, {
      method: "PATCH",
      headers: adminHeaders(actorId),
      body: JSON.stringify({
        enabled: false,
        maintenance: true,
        limits: { minStakeXu: 10, maxStakeXu: 50_000 },
        fees: { feeBps: 250 },
        payouts: { rewardBps: 12_000 }
      })
    });
    if (patched.status !== 200) {
      assert.fail(`patch failed: ${patched.status} ${await patched.text()}`);
    }
    const patchedBody = (await patched.json()) as {
      pendingVersion: number;
      publishedVersion: number;
      pending: {
        version: number;
        enabled: boolean;
        maintenance: boolean;
        fees: { feeBps: number };
        payouts: { rewardBps: number };
      };
      published: { version: number; enabled: boolean };
    };
    assert.equal(patchedBody.publishedVersion, 1);
    assert.equal(patchedBody.pendingVersion, 2);
    assert.equal(patchedBody.pending.version, 2);
    assert.equal(patchedBody.pending.enabled, false);
    assert.equal(patchedBody.pending.maintenance, true);
    assert.equal(patchedBody.pending.fees.feeBps, 250);
    assert.equal(patchedBody.pending.payouts.rewardBps, 12_000);
    assert.equal(patchedBody.published.enabled, true);
    assert.equal(await redis.get(gameConfigRedisKey(GAME)), null);
    assert.equal(worker.get(GAME).version, 1);
    assert.equal(worker.get(GAME).enabled, true);

    const versions = await fetch(`${admin.url}/admin/games/${GAME}/versions`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(versions.status, 200);
    const versionsBody = (await versions.json()) as {
      versions: Array<{ version: number; status: string }>;
    };
    assert.equal(versionsBody.versions[0]?.version, 2);
    assert.equal(versionsBody.versions[0]?.status, "pending");
    const reviewed = await fetch(`${admin.url}/admin/games/${GAME}/versions/2`, {
      headers: adminHeaders(cskhId)
    });
    assert.equal(reviewed.status, 200);
    const reviewedBody = (await reviewed.json()) as { version: number; status: string };
    assert.equal(reviewedBody.version, 2);
    assert.equal(reviewedBody.status, "pending");

    const rolled = await fetch(`${admin.url}/admin/games/${GAME}/rollback`, {
      method: "POST",
      headers: adminHeaders(actorId),
      body: JSON.stringify({ reason: "limits too tight" })
    });
    assert.equal(rolled.status, 200);
    const rolledBody = (await rolled.json()) as {
      pendingVersion: number | null;
      publishedVersion: number;
    };
    assert.equal(rolledBody.pendingVersion, null);
    assert.equal(rolledBody.publishedVersion, 1);
    assert.equal(await redis.get(gameConfigRedisKey(GAME)), null);
    const rolledVersion = await pool.query<{ status: string }>(
      `SELECT status FROM casino.game_config_versions WHERE game_code = $1 AND version = 2`,
      [GAME]
    );
    assert.equal(rolledVersion.rows[0]?.status, "rolled_back");

    const patchedAgain = await fetch(`${admin.url}/admin/games/${GAME}`, {
      method: "PATCH",
      headers: adminHeaders(actorId),
      body: JSON.stringify({
        enabled: true,
        maintenance: true,
        minStakeXu: 5,
        maxStakeXu: 20_000,
        feeBps: 150,
        rewardBps: 15_000
      })
    });
    assert.equal(patchedAgain.status, 200);
    const pendingAgain = (await patchedAgain.json()) as { pendingVersion: number };
    assert.equal(pendingAgain.pendingVersion, 3);
    assert.equal(await redis.get(gameConfigRedisKey(GAME)), null);

    const reloaded = await fetch(`${admin.url}/admin/games/${GAME}/reload`, {
      method: "POST",
      headers: adminHeaders(actorId)
    });
    if (reloaded.status !== 200) {
      assert.fail(`reload failed: ${reloaded.status} ${await reloaded.text()}`);
    }
    const reloadedBody = (await reloaded.json()) as {
      pendingVersion: number | null;
      publishedVersion: number;
      maintenance: boolean;
      fees: { feeBps: number };
      payouts: { rewardBps: number };
      limits: { maxStakeXu: number };
    };
    assert.equal(reloadedBody.pendingVersion, null);
    assert.equal(reloadedBody.publishedVersion, 3);
    assert.equal(reloadedBody.maintenance, true);
    assert.equal(reloadedBody.fees.feeBps, 150);
    assert.equal(reloadedBody.payouts.rewardBps, 15_000);
    assert.equal(reloadedBody.limits.maxStakeXu, 20_000);

    const cached = await redis.get(gameConfigRedisKey(GAME));
    assert.ok(cached);
    const cachedBody = JSON.parse(cached) as {
      version: number;
      maintenance: boolean;
      fees: { feeBps: number };
      payouts: { rewardBps: number };
      unit: string;
    };
    assert.equal(cachedBody.version, 3);
    assert.equal(cachedBody.maintenance, true);
    assert.equal(cachedBody.fees.feeBps, 150);
    assert.equal(cachedBody.payouts.rewardBps, 15_000);
    assert.equal(cachedBody.unit, "xu");

    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && worker.get(GAME).version !== 3) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(worker.get(GAME).version, 3);
    assert.equal(worker.get(GAME).maintenance, true);
    assert.equal(worker.get(GAME).fees.feeBps, 150);
    assert.equal(worker.get(GAME).payouts.rewardBps, 15_000);

    const auditRows = await pool.query<{
      action: string;
      before_value: { pendingVersion?: number | null; publishedVersion?: number | null };
      after_value: { pendingVersion?: number | null; publishedVersion?: number | null };
    }>(
      `SELECT action, before_value, after_value
         FROM casino.admin_audit_log
        WHERE actor_user_id = $1 AND resource_id = $2
        ORDER BY created_at ASC, id ASC`,
      [actorId, GAME]
    );
    assert.deepEqual(
      auditRows.rows.map((row) => row.action),
      ["game.config.write", "game.config.rollback", "game.config.write", "game.config.reload"]
    );
    assert.equal(auditRows.rows[0]?.before_value.pendingVersion, null);
    assert.equal(auditRows.rows[0]?.after_value.pendingVersion, 2);
    assert.equal(auditRows.rows[1]?.before_value.pendingVersion, 2);
    assert.equal(auditRows.rows[1]?.after_value.pendingVersion, null);
    assert.equal(auditRows.rows[3]?.after_value.publishedVersion, 3);
  } finally {
    await worker.stop();
    await admin.close();
    await publisher.close();
    await resetGame(pool, redis);
    await pool.query(`DELETE FROM casino.admin_audit_log WHERE actor_user_id = ANY($1::uuid[])`, [
      [actorId, cskhId]
    ]);
    await pool.query(`DELETE FROM casino.users WHERE id = ANY($1::uuid[])`, [[actorId, cskhId]]);
    await redis.quit();
    await pool.end();
  }
});
