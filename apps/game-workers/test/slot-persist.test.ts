import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { SlotFeatureSession } from "../src/slot/session.ts";
import {
  PgSlotFeatureStore,
  RedisSlotFeatureStore,
  redisFeatureKey,
  type SlotFeatureState
} from "../src/slot/store.ts";
import { ROW_COUNT, REEL_COUNT, type SlotMatrix, type SlotSymbol } from "../src/slot/math.ts";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;

function scatterMatrix(): SlotMatrix {
  const matrix: SlotMatrix = Array.from({ length: ROW_COUNT }, () =>
    Array.from({ length: REEL_COUNT }, () => "JACK" as SlotSymbol)
  );
  matrix[0]![0] = "SCATTER";
  matrix[0]![1] = "SCATTER";
  matrix[0]![2] = "SCATTER";
  return matrix;
}

async function insertUser(pool: pg.Pool, username: string): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [username, "Slot Player"]
  );
  const id = inserted.rows[0]?.id;
  assert.ok(id);
  return id;
}

test("PostgreSQL restores remaining Free Spins and multiplier after the player leaves", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for slot_feature_state persistence");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const userId = await insertUser(pool, `slt${suffix}`);
  const store = new PgSlotFeatureStore(pool);
  const session = new SlotFeatureSession(store);

  try {
    await session.playPaidSpin({
      userId,
      totalBet: 50,
      handId: "55555555-5555-5555-5555-555555555555",
      matrix: scatterMatrix()
    });
    const quiet: SlotMatrix = Array.from({ length: ROW_COUNT }, () =>
      Array.from({ length: REEL_COUNT }, () => "TEN" as SlotSymbol)
    );
    await session.playFreeSpin({ userId, matrix: quiet });
    await session.playFreeSpin({ userId, matrix: quiet });

    const saved = await store.get(userId);
    assert.ok(saved);
    assert.equal(saved.remainingFreeSpins, 8);
    assert.equal(saved.playedFreeSpins, 2);
    assert.equal(saved.multiplier, 2);
    assert.equal(saved.totalBet, 50);

    const reopenPool = new pg.Pool({ connectionString: databaseUrl });
    const reopened = new PgSlotFeatureStore(reopenPool);
    const resumed = await new SlotFeatureSession(reopened).resume(userId);
    assert.ok(resumed);
    assert.equal(resumed.remainingFreeSpins, 8);
    assert.equal(resumed.playedFreeSpins, 2);
    assert.equal(resumed.multiplier, 2);
    assert.equal(resumed.handId, saved.handId);
    assert.equal(resumed.unpaidWin, saved.unpaidWin);
    assert.equal(resumed.totalBet, 50);
    await reopenPool.end();
  } finally {
    await pool.query(`DELETE FROM casino.slot_feature_state WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM casino.users WHERE id = $1`, [userId]);
    await pool.end();
  }
});

test("Redis restores remaining Free Spins and multiplier after the player leaves", async (t) => {
  if (!redisUrl) {
    t.skip("REDIS_URL is required for Redis free-spin persistence");
    return;
  }

  const userId = `redis-user-${Date.now()}`;
  const store = new RedisSlotFeatureStore(redisUrl);
  const session = new SlotFeatureSession(store);

  try {
    await session.playPaidSpin({
      userId,
      totalBet: 100,
      handId: "66666666-6666-6666-6666-666666666666",
      matrix: scatterMatrix()
    });
    const before = await session.resume(userId);
    assert.ok(before);
    assert.equal(before.remainingFreeSpins, 10);
    assert.equal(before.multiplier, 2);

    await store.close();
    const reopened = new RedisSlotFeatureStore(redisUrl);
    const resumed = await new SlotFeatureSession(reopened).resume(userId);
    assert.ok(resumed);
    assert.equal(resumed.remainingFreeSpins, before.remainingFreeSpins);
    assert.equal(resumed.multiplier, before.multiplier);
    assert.equal(resumed.totalBet, 100);
    assert.equal(resumed.handId, before.handId);
    const raw = await reopened.get(userId);
    assert.ok(raw);
    assert.equal((raw as SlotFeatureState).playedFreeSpins, 0);
    await reopened.delete(userId);
    await reopened.close();
    assert.equal(redisFeatureKey(userId), `slot:feature:${userId}`);
  } catch (error) {
    await store.delete(userId).catch(() => undefined);
    await store.close().catch(() => undefined);
    throw error;
  }
});
