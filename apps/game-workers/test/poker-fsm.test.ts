import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type DbPool } from "@casino/shared";
import { ensureUserAccounts, grant } from "@casino/ledger";
import {
  blindsFromStake,
  createPokerTableFsm,
  createRoomManager,
  PokerFsmError,
  type PokerHandSnapshot,
  type PokerSeatView,
  type PokerTableFsm,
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
    [`p_${suffix}`, `${suffix}@example.test`, `p_${suffix}`]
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

function manager(): RoomManager {
  return createRoomManager({
    pool,
    redisUrl: process.env.REDIS_URL,
    keyPrefix: `poker-fsm-${randomUUID().slice(0, 8)}`
  });
}

async function rejects(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (error: unknown) => error instanceof PokerFsmError && error.code === code);
}

function playerBySeat(hand: PokerHandSnapshot, seat: number) {
  const player = hand.players.find((entry) => entry.seat === seat);
  assert.ok(player, `missing seat ${seat}`);
  return player;
}

async function seatTable(rooms: RoomManager, count: number, stakeXu = 10) {
  const users: string[] = [];
  for (let i = 0; i < count; i += 1) users.push(await createUser(1000));
  const room = await rooms.createRoom({ userId: users[0], gameCode: "poker", stakeXu });
  for (let i = 1; i < count; i += 1) {
    await rooms.joinRoom({ userId: users[i], roomId: room.id });
  }
  const seated = await rooms.getRoom(room.id);
  return { users, room: seated };
}

async function checkStreet(fsm: PokerTableFsm, roomId: string, hand: PokerHandSnapshot) {
  let current = hand;
  while (current.street === hand.street && current.toActUserId) {
    current = await fsm.act(roomId, { userId: current.toActUserId, type: "CHECK" });
  }
  return current;
}

describe("poker table fsm", () => {
  const managers: RoomManager[] = [];

  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await Promise.all(managers.map((entry) => entry.close()));
    await pool.end();
  });

  function track(entry: RoomManager): RoomManager {
    managers.push(entry);
    return entry;
  }

  test("maps CORE-T28 stake to SB/BB", () => {
    assert.deepEqual(blindsFromStake(10), { smallBlindXu: 5, bigBlindXu: 10 });
    assert.deepEqual(blindsFromStake(50), { smallBlindXu: 25, bigBlindXu: 50 });
  });

  test("rotates the dealer button clockwise across hands", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3);
    assert.deepEqual(
      room.players.map((player) => player.seat).sort((a, b) => a - b),
      [0, 1, 2]
    );

    const first = await fsm.startHand({ roomId: room.id });
    assert.equal(first.dealerSeat, 0);
    assert.equal(first.smallBlindSeat, 1);
    assert.equal(first.bigBlindSeat, 2);

    await fsm.act(room.id, { userId: first.toActUserId!, type: "FOLD" });
    const afterUtg = await fsm.getState(room.id);
    await fsm.act(room.id, { userId: afterUtg.toActUserId!, type: "FOLD" });
    assert.equal((await fsm.getState(room.id)).street, "SHOWDOWN");

    const second = await fsm.startHand({ roomId: room.id });
    assert.equal(second.handNumber, 2);
    assert.equal(second.dealerSeat, 1);
    assert.equal(second.smallBlindSeat, 2);
    assert.equal(second.bigBlindSeat, 0);

    await fsm.act(room.id, { userId: second.toActUserId!, type: "FOLD" });
    const secondUtg = await fsm.getState(room.id);
    await fsm.act(room.id, { userId: secondUtg.toActUserId!, type: "FOLD" });

    const third = await fsm.startHand({ roomId: room.id });
    assert.equal(third.dealerSeat, 2);
    assert.equal(third.smallBlindSeat, 0);
    assert.equal(third.bigBlindSeat, 1);
  });

  test("skips an empty seat when rotating the dealer button", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { users, room } = await seatTable(rooms, 4);
    await rooms.leaveRoom({ userId: users[1], roomId: room.id });
    const remaining = await rooms.getRoom(room.id);
    assert.deepEqual(
      remaining.players.map((player) => player.seat).sort((a, b) => a - b),
      [0, 2, 3]
    );

    const first = await fsm.startHand({ roomId: room.id });
    assert.equal(first.dealerSeat, 0);
    await fsm.act(room.id, { userId: first.toActUserId!, type: "FOLD" });
    const facing = await fsm.getState(room.id);
    await fsm.act(room.id, { userId: facing.toActUserId!, type: "FOLD" });

    const second = await fsm.startHand({ roomId: room.id });
    assert.equal(second.dealerSeat, 2);
    assert.equal(second.smallBlindSeat, 3);
    assert.equal(second.bigBlindSeat, 0);
  });

  test("posts small and big blinds from the CORE-T28 table", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3, 10);
    const hand = await fsm.startHand({ roomId: room.id });

    assert.equal(hand.street, "PREFLOP");
    assert.equal(hand.smallBlindXu, 5);
    assert.equal(hand.bigBlindXu, 10);
    assert.equal(hand.currentBetXu, 10);

    const dealer = playerBySeat(hand, 0);
    const sb = playerBySeat(hand, 1);
    const bb = playerBySeat(hand, 2);
    assert.equal(dealer.streetBetXu, 0);
    assert.equal(dealer.stackXu, 400);
    assert.equal(sb.streetBetXu, 5);
    assert.equal(sb.stackXu, 395);
    assert.equal(bb.streetBetXu, 10);
    assert.equal(bb.stackXu, 390);
    assert.equal(sb.contributedXu + bb.contributedXu, 15);
  });

  test("heads-up dealer posts the small blind", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 2, 10);
    const hand = await fsm.startHand({ roomId: room.id });

    assert.equal(hand.dealerSeat, 0);
    assert.equal(hand.smallBlindSeat, 0);
    assert.equal(hand.bigBlindSeat, 1);
    assert.equal(playerBySeat(hand, 0).streetBetXu, 5);
    assert.equal(playerBySeat(hand, 1).streetBetXu, 10);
    assert.equal(hand.toActSeat, 0);
  });

  test("enforces pre-flop and post-flop action order", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });

    assert.equal(hand.toActSeat, 0);
    await rejects(() => fsm.act(room.id, { userId: playerBySeat(hand, 1).userId, type: "CALL" }), "NOT_YOUR_TURN");
    hand = await fsm.getState(room.id);
    assert.equal(hand.toActSeat, 0);

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.street, "PREFLOP");
    assert.equal(hand.toActSeat, 1);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.toActSeat, 2);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });

    assert.equal(hand.street, "FLOP");
    assert.equal(hand.toActSeat, 1);
    assert.equal(hand.currentBetXu, 0);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.toActSeat, 2);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.toActSeat, 0);
  });

  test("heads-up post-flop action starts with the big blind", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 2, 10);
    let hand = await fsm.startHand({ roomId: room.id });
    assert.equal(hand.toActSeat, 0);

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.toActSeat, 1);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.street, "FLOP");
    assert.equal(hand.toActSeat, 1);
  });

  test("ends a betting round only when bets are balanced", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.street, "PREFLOP");
    assert.equal(playerBySeat(hand, 0).streetBetXu, 10);
    assert.equal(playerBySeat(hand, 1).streetBetXu, 5);

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.street, "PREFLOP");
    assert.equal(hand.toActSeat, 2);
    assert.equal(playerBySeat(hand, 1).streetBetXu, 10);

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.street, "FLOP");
    assert.equal(hand.potXu, 30);
    assert.equal(hand.currentBetXu, 0);
    for (const player of hand.players) {
      assert.equal(player.streetBetXu, 0);
      assert.equal(player.acted, false);
    }

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "BET", amountXu: 20 });
    assert.equal(hand.street, "FLOP");
    assert.equal(hand.currentBetXu, 20);
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.street, "FLOP");
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    assert.equal(hand.street, "TURN");
    assert.equal(hand.potXu, 90);
  });

  test("walks pre-flop through showdown after each balanced street", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });
    assert.equal(hand.street, "PREFLOP");

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.street, "FLOP");

    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "TURN");
    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "RIVER");
    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "SHOWDOWN");
    assert.equal(hand.toActUserId, null);
    assert.equal(hand.uncontested, false);
    assert.equal(hand.potXu, 30);
    assert.equal(hand.board.length, 5);
  });

  test("ends the hand when every opponent folds", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "FOLD" });
    assert.equal(hand.street, "PREFLOP");
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "FOLD" });
    assert.equal(hand.street, "SHOWDOWN");
    assert.equal(hand.uncontested, true);
  });

  test("starts a hand from a verified poker room and rejects other tables", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const host = await createUser(1000);
    const poker = await rooms.createRoom({ userId: host, gameCode: "poker", stakeXu: 10 });
    await rejects(() => fsm.startHand({ roomId: poker.id }), "NOT_ENOUGH_PLAYERS");

    const other = await createUser(1000);
    const tienLen = await rooms.createRoom({ userId: other, gameCode: "tien-len", stakeXu: 10 });
    await rejects(() => fsm.startHand({ roomId: tienLen.id }), "NOT_POKER_ROOM");
  });

  test("keeps hole cards private to that seat", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { users, room } = await seatTable(rooms, 3, 10);
    const hand = await fsm.startHand({ roomId: room.id });
    const publicJson = JSON.stringify(hand);

    assert.equal("deck" in hand, false);
    assert.equal("burns" in hand, false);
    assert.equal(publicJson.includes("deck"), false);
    assert.equal(publicJson.includes("holeCards"), false);
    for (const player of hand.players) {
      assert.equal(player.holeCards, undefined);
    }

    const views: PokerSeatView[] = [];
    const seen = new Set<string>();
    for (const userId of users) {
      const view = await fsm.getSeatView(room.id, userId);
      assert.equal(view.viewerUserId, userId);
      assert.equal(view.holeCards.length, 2);
      for (const card of view.holeCards) {
        assert.equal(seen.has(card.code), false);
        seen.add(card.code);
        assert.equal(publicJson.includes(`"${card.code}"`), false);
      }
      views.push(view);
    }
    assert.equal(seen.size, 6);
    assert.equal(views[0].holeCards[0].code === views[1].holeCards[0].code, false);

    await rejects(() => fsm.getSeatView(room.id, "not-in-this-hand"), "NOT_IN_HAND");
  });

  test("deals the board by street after each burn", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { users, room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });
    assert.equal(hand.street, "PREFLOP");
    assert.equal(hand.board.length, 0);

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    assert.equal(hand.street, "FLOP");
    assert.equal(hand.board.length, 3);

    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "TURN");
    assert.equal(hand.board.length, 4);

    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "RIVER");
    assert.equal(hand.board.length, 5);

    const used = new Set(hand.board.map((card) => card.code));
    assert.equal(used.size, 5);
    for (const userId of users) {
      const view = await fsm.getSeatView(room.id, userId);
      for (const card of view.holeCards) {
        assert.equal(used.has(card.code), false);
        used.add(card.code);
      }
    }
    assert.equal(used.size, 11);

    hand = await checkStreet(fsm, room.id, hand);
    assert.equal(hand.street, "SHOWDOWN");
    assert.equal(hand.board.length, 5);
  });

  test("reveals remaining hands at a contested showdown", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { users, room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });

    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CALL" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "CHECK" });
    hand = await checkStreet(fsm, room.id, hand);
    hand = await checkStreet(fsm, room.id, hand);
    hand = await checkStreet(fsm, room.id, hand);

    assert.equal(hand.street, "SHOWDOWN");
    assert.equal(hand.uncontested, false);
    assert.equal(hand.board.length, 5);
    assert.equal("deck" in hand, false);
    for (const player of hand.players) {
      assert.equal(player.folded, false);
      assert.equal(player.holeCards?.length, 2);
    }

    for (const userId of users) {
      const view = await fsm.getSeatView(room.id, userId);
      const publicPlayer = hand.players.find((player) => player.userId === userId);
      assert.ok(publicPlayer?.holeCards);
      assert.deepEqual(
        publicPlayer.holeCards.map((card) => card.code),
        view.holeCards.map((card) => card.code)
      );
    }
  });

  test("does not reveal hole cards after a fold win", async () => {
    const rooms = track(manager());
    const fsm = createPokerTableFsm({ rooms });
    const { users, room } = await seatTable(rooms, 3, 10);
    let hand = await fsm.startHand({ roomId: room.id });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "FOLD" });
    hand = await fsm.act(room.id, { userId: hand.toActUserId!, type: "FOLD" });

    assert.equal(hand.street, "SHOWDOWN");
    assert.equal(hand.uncontested, true);
    assert.equal(JSON.stringify(hand).includes("holeCards"), false);
    for (const player of hand.players) {
      assert.equal(player.holeCards, undefined);
    }

    const winner = hand.players.find((player) => !player.folded);
    assert.ok(winner);
    const view = await fsm.getSeatView(room.id, winner.userId);
    assert.equal(view.holeCards.length, 2);
    assert.equal(users.includes(winner.userId), true);
  });
});
