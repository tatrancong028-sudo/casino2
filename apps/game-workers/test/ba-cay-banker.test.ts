import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type Card, type DbPool, type Rank36, type Suit } from "@casino/shared";
import { ensureUserAccounts, grant, lockFunds, settleLoss } from "@casino/ledger";
import {
  BankerError,
  bankerMinXu,
  createBaCayBankerManager,
  createRoomManager,
  type BaCayBankerManager,
  type RoomManager
} from "../src/index.js";

process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

const SUIT_CODE: Record<Suit, string> = {
  clubs: "c",
  diamonds: "d",
  hearts: "h",
  spades: "s"
};

function card(rank: Rank36, suit: Suit): Card {
  return { rank, suit, code: `${rank.toLowerCase()}${SUIT_CODE[suit]}` };
}

async function createUser(amount: number): Promise<string> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const inserted = await pool.query(
    `INSERT INTO casino.users (username, email, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`b_${suffix}`, `${suffix}@example.test`, `b_${suffix}`]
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

async function dropBankroll(userId: string, amount: number): Promise<void> {
  await lockFunds(pool, {
    idempotencyKey: `test:lock:${userId}:${amount}:${randomUUID()}`,
    userId,
    amount,
    businessRef: `test-lock:${userId}`,
    actor: "test"
  });
  await settleLoss(pool, {
    idempotencyKey: `test:loss:${userId}:${amount}:${randomUUID()}`,
    userId,
    amount,
    businessRef: `test-loss:${userId}`,
    actor: "test"
  });
}

async function rejects(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (error: unknown) => error instanceof BankerError && error.code === code);
}

describe("ba cay banker manager", () => {
  const roomsList: RoomManager[] = [];
  const bankers: BaCayBankerManager[] = [];

  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await Promise.all(bankers.map((entry) => entry.close()));
    await Promise.all(roomsList.map((entry) => entry.close()));
    await pool.end();
  });

  function table(): { rooms: RoomManager; banker: BaCayBankerManager } {
    const prefix = `bacay-test-${randomUUID().slice(0, 8)}`;
    const rooms = createRoomManager({
      pool,
      redisUrl: process.env.REDIS_URL,
      keyPrefix: prefix
    });
    const banker = createBaCayBankerManager({
      pool,
      rooms,
      redisUrl: process.env.REDIS_URL,
      keyPrefix: prefix
    });
    roomsList.push(rooms);
    bankers.push(banker);
    return { rooms, banker };
  }

  test("rejects a player below the banker minimum", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const poor = await createUser(minXu - 1);
    const rich = await createUser(minXu);
    const room = await rooms.createRoom({ userId: rich, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: poor, roomId: room.id });

    await rejects(() => banker.takeBanker({ roomId: room.id, userId: poor }), "INSUFFICIENT_BALANCE");

    const taken = await banker.takeBanker({ roomId: room.id, userId: rich });
    assert.equal(taken.bankerUserId, rich);
    assert.equal(taken.bankerMinXu, minXu);

    await rejects(
      () => banker.sellBanker({ roomId: room.id, fromUserId: rich, toUserId: poor }),
      "INSUFFICIENT_BALANCE"
    );
    assert.equal((await banker.getState(room.id)).bankerUserId, rich);
  });

  test("sells the banker role to a seated player who meets the minimum", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const host = await createUser(minXu);
    const buyer = await createUser(minXu);
    const room = await rooms.createRoom({ userId: host, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: buyer, roomId: room.id });
    await banker.takeBanker({ roomId: room.id, userId: host });

    const sold = await banker.sellBanker({
      roomId: room.id,
      fromUserId: host,
      toUserId: buyer
    });
    assert.equal(sold.bankerUserId, buyer);
    assert.equal(sold.reason, "sold");
  });

  test("rotates the banker when a player wins with 10 points and the rule is on", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const host = await createUser(minXu);
    const winner = await createUser(minXu);
    const room = await rooms.createRoom({ userId: host, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: winner, roomId: room.id });
    await banker.openTable({ roomId: room.id, rotateOnTen: true });
    assert.equal((await banker.getState(room.id)).bankerUserId, host);

    const rotated = await banker.rotateAfterHand({
      roomId: room.id,
      hands: [
        { userId: host, cards: [card("2", "clubs"), card("3", "clubs"), card("4", "clubs")] },
        { userId: winner, cards: [card("9", "diamonds"), card("9", "hearts"), card("2", "diamonds")] }
      ]
    });
    assert.equal(rotated.bankerUserId, winner);
    assert.equal(rotated.reason, "rotated");
  });

  test("keeps the banker after a 10-point win when the rule is off", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const host = await createUser(minXu);
    const winner = await createUser(minXu);
    const room = await rooms.createRoom({ userId: host, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: winner, roomId: room.id });
    await banker.openTable({ roomId: room.id, rotateOnTen: false });

    const kept = await banker.rotateAfterHand({
      roomId: room.id,
      hands: [
        { userId: host, cards: [card("2", "clubs"), card("3", "clubs"), card("4", "clubs")] },
        { userId: winner, cards: [card("9", "diamonds"), card("9", "hearts"), card("2", "diamonds")] }
      ]
    });
    assert.equal(kept.bankerUserId, host);
    assert.equal(kept.rotateOnTen, false);
  });

  test("transfers the banker when the banker falls below the minimum", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const host = await createUser(minXu + 50);
    const next = await createUser(minXu);
    const room = await rooms.createRoom({ userId: host, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: next, roomId: room.id });
    await banker.openTable({ roomId: room.id });
    assert.equal((await banker.getState(room.id)).bankerUserId, host);

    await dropBankroll(host, 51);
    const transferred = await banker.refresh(room.id);
    assert.equal(transferred.bankerUserId, next);
    assert.equal(transferred.reason, "below-min");
  });

  test("transfers the banker when the banker leaves the table", async () => {
    const { rooms, banker } = table();
    const minXu = bankerMinXu(10);
    const host = await createUser(minXu);
    const next = await createUser(minXu);
    const room = await rooms.createRoom({ userId: host, gameCode: "ba-cay", stakeXu: 10 });
    await rooms.joinRoom({ userId: next, roomId: room.id });
    await banker.openTable({ roomId: room.id });
    assert.equal((await banker.getState(room.id)).bankerUserId, host);

    await rooms.leaveRoom({ userId: host, roomId: room.id });
    const transferred = await banker.refresh(room.id);
    assert.equal(transferred.bankerUserId, next);
    assert.equal(transferred.reason, "left");
    assert.equal((await rooms.getRoom(room.id)).players.length, 1);
  });
});
