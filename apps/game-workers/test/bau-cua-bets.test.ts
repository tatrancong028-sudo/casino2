import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type DbPool } from "@casino/shared";
import { ensureUserAccounts, getWallet, grant, lockFunds } from "@casino/ledger";
import { createClient, type RedisClientType } from "redis";
import {
  BauCuaBetError,
  BauCuaBettingTable,
  BauCuaSessionFsm,
  createBauCuaSpotPublisher,
  createBauCuaSessionFsm,
  tableChannel,
  type BauCuaPublicBoard,
  type BauCuaRng,
  type BauCuaSpotsFanout
} from "../src/index.js";

process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function sequenceRng(values: number[]): BauCuaRng {
  let index = 0;
  return {
    int() {
      if (index >= values.length) throw new Error("sequence RNG exhausted");
      const value = values[index];
      index += 1;
      return value;
    }
  };
}

async function createUser(amount = 1000): Promise<string> {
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
  await grant(pool, {
    idempotencyKey: `test:grant:${userId}`,
    userId,
    amount,
    businessRef: `test-grant:${userId}`,
    actor: "test"
  });
  return userId;
}

function hiddenPayload(value: unknown): string {
  return JSON.stringify(value);
}

function assertOutcomeHidden(raw: string) {
  assert.equal(raw.includes('"dice"'), false);
  assert.equal(raw.includes('"multiplier"'), false);
  assert.equal(raw.includes('"multiplierRoll"'), false);
  assert.equal(raw.includes('"outcome":{'), false);
}

describe("BCU-T04 Bầu Cua multi-spot bets", () => {

  test("public snapshot hides dice and multiplier until REVEALING", () => {
    const fsm = createBauCuaSessionFsm({
      tableId: tableId("bcu-public"),
      rng: sequenceRng([0, 1, 2, 997])
    });
    assert.equal(fsm instanceof BauCuaSessionFsm, true);

    const hidden = fsm.publicSnapshot();
    assert.equal(hidden.outcome, null);
    assert.equal(hidden.phase, "BETTING");
    assertOutcomeHidden(hiddenPayload(hidden));
    assertOutcomeHidden(hiddenPayload(fsm));
    assert.equal(Object.hasOwn(fsm, "outcome"), false);
    assert.equal(Object.hasOwn(fsm, "#outcome"), false);

    fsm.lock();
    assert.equal(fsm.publicSnapshot().outcome, null);
    assertOutcomeHidden(hiddenPayload(fsm));

    fsm.reveal();
    const revealed = fsm.publicSnapshot();
    assert.deepEqual(revealed.outcome?.dice, [0, 1, 2]);
    assert.equal(revealed.outcome?.multiplier, 5);
  });

  test("places several mascot spots in one request and locks the xu sum", async () => {
    const userId = await createUser(1000);
    const table = new BauCuaBettingTable({
      tableId: tableId("bcu-multi"),
      pool,
      rng: sequenceRng([0, 1, 2, 0])
    });

    const result = await table.placeBets({
      userId,
      idempotencyKey: `multi-${userId}`,
      spots: [
        { face: "BAU", amount: 100 },
        { spot: 1, amount: 50 },
        { face: "TOM", amount: 20 }
      ]
    });

    assert.equal(result.replayed, false);
    assert.deepEqual(
      result.bets.map((bet) => [bet.face, bet.amount]),
      [
        [0, 100],
        [1, 50],
        [2, 20]
      ]
    );
    assert.deepEqual(result.spots, [100, 50, 20, 0, 0, 0]);
    assert.deepEqual(result.userSpots, [100, 50, 20, 0, 0, 0]);
    assert.equal(result.wallet.available, "830");
    assert.equal(result.wallet.locked, "170");
    assert.equal(result.board.outcome, null);
    assertOutcomeHidden(hiddenPayload(result.board));
    assertOutcomeHidden(hiddenPayload(table));

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "830");
    assert.equal(wallet.locked, "170");
  });

  test("atomic lock failure leaves wallet and six spot totals unchanged", async () => {
    const userId = await createUser(1000);
    const table = new BauCuaBettingTable({
      tableId: tableId("bcu-atomic"),
      pool,
      rng: sequenceRng([3, 3, 3, 0])
    });

    await assert.rejects(
      () =>
        table.placeBets({
          userId,
          idempotencyKey: `atomic-${userId}`,
          spots: { BAU: 600, CUA: 500 }
        }),
      (error: unknown) => error instanceof BauCuaBetError && error.code === "INSUFFICIENT_AVAILABLE"
    );

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "1000");
    assert.equal(wallet.locked, "0");
    assert.deepEqual(table.publicBoard().spots, [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(table.userSpots(userId), [0, 0, 0, 0, 0, 0]);

    const stillLockable = await lockFunds(pool, {
      idempotencyKey: `atomic-after:${userId}`,
      userId,
      amount: 1000,
      businessRef: "atomic-after",
      actor: "test"
    });
    assert.equal(stillLockable.wallet.available, "0");
    assert.equal(stillLockable.wallet.locked, "1000");
  });

  test("rejects a bet over the configured spot limit", async () => {
    const userId = await createUser(1000);
    const table = new BauCuaBettingTable({
      tableId: tableId("bcu-limit"),
      pool,
      limits: { userMaxPerDoor: 80 },
      rng: sequenceRng([4, 4, 1, 0])
    });

    await table.placeBets({
      userId,
      idempotencyKey: `limit-ok-${userId}`,
      spots: { GA: 50 }
    });

    await assert.rejects(
      () =>
        table.placeBets({
          userId,
          idempotencyKey: `limit-over-${userId}`,
          spots: [
            { face: "GA", amount: 40 },
            { face: "NAI", amount: 10 }
          ]
        }),
      (error: unknown) => error instanceof BauCuaBetError && error.code === "SPOT_LIMIT"
    );

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "950");
    assert.equal(wallet.locked, "50");
    assert.deepEqual(table.publicBoard().spots, [0, 0, 0, 0, 50, 0]);
  });

  test("rebet repeats the previous round's spots", async () => {
    const userId = await createUser(1000);
    const table = new BauCuaBettingTable({
      tableId: tableId("bcu-rebet"),
      pool,
      rng: sequenceRng([0, 1, 2, 0, 5, 4, 3, 10])
    });

    await table.placeBets({
      userId,
      idempotencyKey: `rebet-r1-${userId}`,
      spots: { BAU: 40, CA: 30 }
    });
    table.lock();
    table.reveal();
    table.payout();
    table.nextRound();

    assert.equal(table.getRound(), 2);
    assert.equal(table.canAcceptBets(), true);
    assert.deepEqual(table.publicBoard().spots, [0, 0, 0, 0, 0, 0]);
    assert.equal(table.publicBoard().outcome, null);

    const replayed = await table.rebet({
      userId,
      idempotencyKey: `rebet-r2-${userId}`
    });
    assert.deepEqual(replayed.userSpots, [40, 0, 0, 30, 0, 0]);
    assert.deepEqual(replayed.spots, [40, 0, 0, 30, 0, 0]);
    assert.equal(replayed.wallet.available, "860");
    assert.equal(replayed.wallet.locked, "140");
    assertOutcomeHidden(hiddenPayload(replayed.board));
  });
});

describe("BCU-T04 six-spot totals broadcast", () => {
  let subscriber: RedisClientType;
  let publisher: Awaited<ReturnType<typeof createBauCuaSpotPublisher>>;

  before(async () => {
    subscriber = createClient({ url: process.env.REDIS_URL }) as RedisClientType;
    await subscriber.connect();
    publisher = await createBauCuaSpotPublisher({ instanceId: "bcu-spots-test" });
  });

  after(async () => {
    await publisher.close();
    if (subscriber.isOpen) await subscriber.quit();
    await pool.end();
  });

  test("a successful multi-spot bet broadcasts the six totals on the table channel", async () => {
    const userId = await createUser(1000);
    const id = tableId("bcu-fanout");
    const channel = tableChannel(id);
    const received: BauCuaSpotsFanout[] = [];
    await subscriber.subscribe(channel, (raw) => {
      received.push(JSON.parse(raw) as BauCuaSpotsFanout);
    });

    const table = new BauCuaBettingTable({
      tableId: id,
      pool,
      publisher,
      rng: sequenceRng([1, 2, 3, 999])
    });

    await table.placeBets({
      userId,
      idempotencyKey: `fanout-${userId}`,
      spots: [
        { face: 0, amount: 10 },
        { face: 5, amount: 70 }
      ]
    });

    const deadline = Date.now() + 2000;
    while (received.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    assert.equal(received.length, 1);
    const message = received[0];
    assert.equal(message.target, "room");
    assert.equal(message.roomId, id);
    assert.equal(message.originInstanceId, "bcu-spots-test");
    assert.equal(message.payload.type, "bau-cua.spots");
    assert.equal(message.payload.game, "bau-cua");
    assert.deepEqual(message.payload.spots, [10, 0, 0, 0, 0, 70]);
    assert.equal(message.payload.phase, "BETTING");
    assert.equal(message.payload.acceptsBets, true);
    const raw = hiddenPayload(message);
    assertOutcomeHidden(raw);
    assert.equal(raw.includes("BauCuaSessionFsm"), false);
    const board: BauCuaPublicBoard = table.publicBoard();
    assert.equal(board.outcome, null);

    await subscriber.unsubscribe(channel);
  });
});
