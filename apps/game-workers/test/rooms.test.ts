import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createClient } from "redis";
import { createPool, type DbPool } from "@casino/shared";
import { ensureUserAccounts, grant } from "@casino/ledger";
import {
  createPvpWorker,
  createRoomManager,
  RoomError,
  TABLE_CHANNEL_PREFIX,
  type PvpWorker,
  type RoomManager
} from "../src/index.js";

process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

async function createUser(amount: number): Promise<string> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const inserted = await pool.query(
    `INSERT INTO casino.users (username, email, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`r_${suffix}`, `${suffix}@example.test`, `r_${suffix}`]
  );
  const userId = inserted.rows[0].id as string;
  await pool.query(
    `INSERT INTO casino.user_credentials (user_id, password_hash, password_algo)
     VALUES ($1, 'x', 'argon2id')`,
    [userId]
  );
  await ensureUserAccounts(pool, userId);
  if (amount > 0) {
    await grant(pool, {
      idempotencyKey: `test:grant:${userId}`,
      userId,
      amount,
      businessRef: `test-grant:${userId}`,
      actor: "test"
    });
  }
  return userId;
}

function manager(now?: () => number): RoomManager {
  return createRoomManager({
    pool,
    redisUrl: process.env.REDIS_URL,
    keyPrefix: `pvp-test-${randomUUID().slice(0, 8)}`,
    emptyTtlMs: 40,
    idleTtlMs: 80,
    now
  });
}

async function rejects(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (error: unknown) => error instanceof RoomError && error.code === code);
}

describe("pvp room manager", () => {
  const managers: RoomManager[] = [];
  const workers: PvpWorker[] = [];

  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await Promise.all(workers.map((entry) => entry.stop()));
    await Promise.all(managers.map((entry) => entry.close()));
    await pool.end();
  });

  function track(entry: RoomManager): RoomManager {
    managers.push(entry);
    return entry;
  }

  test("creates a table at a chosen stake and seats the host", async () => {
    const rooms = track(manager());
    const host = await createUser(1000);
    const stakes = await rooms.listStakes("tien-len");
    assert.deepEqual(
      stakes.map((level) => level.stakeXu),
      [10, 50, 100, 500, 1000]
    );

    const room = await rooms.createRoom({ userId: host, gameCode: "tien-len", stakeXu: 100 });
    assert.equal(room.gameCode, "tien-len");
    assert.equal(room.stakeXu, 100);
    assert.equal(room.minBalanceXu, 100);
    assert.equal(room.maxPlayers, 4);
    assert.equal(room.players.length, 1);
    assert.equal(room.players[0].userId, host);
    assert.equal((await rooms.getRoom(room.id)).id, room.id);
  });

  test("quick join fills a waiting table at the same game and stake", async () => {
    const rooms = track(manager());
    const host = await createUser(1000);
    const guest = await createUser(1000);
    const otherStake = await createUser(1000);

    const created = await rooms.createRoom({ userId: host, gameCode: "poker", stakeXu: 50 });
    const joined = await rooms.quickJoin({ userId: guest, gameCode: "poker", stakeXu: 50 });
    assert.equal(joined.id, created.id);
    assert.equal(joined.players.length, 2);

    const separate = await rooms.quickJoin({ userId: otherStake, gameCode: "poker", stakeXu: 100 });
    assert.notEqual(separate.id, created.id);
    assert.equal(separate.stakeXu, 100);
    assert.equal(separate.players.length, 1);
  });

  test("rejects create and join when available xu is below the table minimum", async () => {
    const rooms = track(manager());
    const rich = await createUser(1000);
    const poor = await createUser(40);
    const room = await rooms.createRoom({ userId: rich, gameCode: "ba-cay", stakeXu: 50 });

    await rejects(
      () => rooms.createRoom({ userId: poor, gameCode: "ba-cay", stakeXu: 50 }),
      "INSUFFICIENT_BALANCE"
    );
    await rejects(() => rooms.joinRoom({ userId: poor, roomId: room.id }), "INSUFFICIENT_BALANCE");
    await rejects(
      () => rooms.quickJoin({ userId: poor, gameCode: "ba-cay", stakeXu: 50 }),
      "INSUFFICIENT_BALANCE"
    );
    assert.equal((await rooms.getRoom(room.id)).players.length, 1);
  });

  test("rejects an unknown stake and a house game", async () => {
    const rooms = track(manager());
    const userId = await createUser(1000);
    await rejects(
      () => rooms.createRoom({ userId, gameCode: "poker", stakeXu: 25 }),
      "UNSUPPORTED_STAKE"
    );
    await rejects(
      () => rooms.createRoom({ userId, gameCode: "tai-xiu", stakeXu: 50 }),
      "UNSUPPORTED_GAME"
    );
  });

  test("publishes table events on the CORE-T21 room channel", async () => {
    const rooms = track(manager());
    const host = await createUser(1000);
    const subscriber = createClient({ url: process.env.REDIS_URL });
    await subscriber.connect();
    const received: string[] = [];
    try {
      const room = await rooms.createRoom({ userId: host, gameCode: "poker", stakeXu: 10 });
      await subscriber.subscribe(`${TABLE_CHANNEL_PREFIX}${room.id}`, (raw) => {
        received.push(raw);
      });
      await rooms.heartbeat({ userId: host, roomId: room.id });
      await rooms.leaveRoom({ userId: host, roomId: room.id });
      const deadline = Date.now() + 1000;
      while (received.length === 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.ok(received.length >= 1);
      const parsed = JSON.parse(received[0]) as { target: string; roomId: string; payload: { event: string } };
      assert.equal(parsed.target, "room");
      assert.equal(parsed.roomId, room.id);
      assert.equal(parsed.payload.event, "room.left");
    } finally {
      await subscriber.quit();
    }
  });

  test("sweeps empty and idle zombie rooms and frees the seat", async () => {
    let clock = 1_000_000;
    const rooms = track(manager(() => clock));
    const host = await createUser(1000);
    const idleHost = await createUser(1000);

    const empty = await rooms.createRoom({ userId: host, gameCode: "tien-len", stakeXu: 10 });
    await rooms.leaveRoom({ userId: host, roomId: empty.id });
    clock += 39;
    assert.deepEqual((await rooms.sweepZombies(clock)).removed, []);
    clock += 2;
    const emptySweep = await rooms.sweepZombies(clock);
    assert.deepEqual(emptySweep.removed, [empty.id]);
    await rejects(() => rooms.getRoom(empty.id), "ROOM_NOT_FOUND");

    const idle = await rooms.createRoom({ userId: idleHost, gameCode: "tien-len", stakeXu: 10 });
    clock += 79;
    assert.deepEqual((await rooms.sweepZombies(clock)).removed, []);
    clock += 2;
    const idleSweep = await rooms.sweepZombies(clock);
    assert.deepEqual(idleSweep.removed, [idle.id]);
    await rejects(() => rooms.getRoom(idle.id), "ROOM_NOT_FOUND");

    const replacement = await rooms.createRoom({
      userId: idleHost,
      gameCode: "tien-len",
      stakeXu: 10
    });
    assert.notEqual(replacement.id, idle.id);
  });

  test("scheduled sweep removes an empty room without the test calling sweep", async () => {
    const worker = createPvpWorker({
      pool,
      redisUrl: process.env.REDIS_URL,
      keyPrefix: `pvp-sched-${randomUUID().slice(0, 8)}`,
      emptyTtlMs: 40,
      idleTtlMs: 80,
      sweepIntervalMs: 20
    });
    workers.push(worker);
    await worker.start();
    assert.equal(worker.isRunning(), true);

    const host = await createUser(1000);
    const room = await worker.rooms.createRoom({
      userId: host,
      gameCode: "tien-len",
      stakeXu: 10
    });
    await worker.rooms.leaveRoom({ userId: host, roomId: room.id });
    assert.equal((await worker.rooms.getRoom(room.id)).players.length, 0);

    const deadline = Date.now() + 1500;
    let removed = false;
    while (Date.now() < deadline) {
      try {
        await worker.rooms.getRoom(room.id);
      } catch (error) {
        if (error instanceof RoomError && error.code === "ROOM_NOT_FOUND") {
          removed = true;
          break;
        }
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(removed, true);
  });
});
