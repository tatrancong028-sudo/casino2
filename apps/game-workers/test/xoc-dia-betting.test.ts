import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import {
  getXocDiaGameConfig,
  resetXocDiaGameConfig,
  setXocDiaGameConfig
} from "@casino/backoffice";
import { ensureUserAccounts, getWallet, grant } from "@casino/ledger";
import { createPool, type DbPool } from "@casino/shared";
import { createClient, type RedisClientType } from "redis";
import {
  XOC_DIA_DOORS,
  XocDiaBetError,
  advanceXocDiaTable,
  bindXocDiaLedger,
  closeXocDiaPublisher,
  createXocDiaTable,
  doubleXocDiaBets,
  getXocDiaTable,
  placeXocDiaBet,
  publicXocDiaSnapshot,
  rebetXocDia,
  resetXocDiaTables,
  serializePublicXocDiaSnapshot,
  startXocDiaBetting,
  tableChannel,
  xocDiaPlayerBets
} from "../src/index.js";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

async function createUser(amount = 50_000): Promise<string> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const inserted = await pool.query(
    `INSERT INTO casino.users (username, email, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`xd_${suffix}`, `${suffix}@example.test`, `xd_${suffix}`]
  );
  const userId = inserted.rows[0].id as string;
  await pool.query(
    `INSERT INTO casino.user_credentials (user_id, password_hash, password_algo)
     VALUES ($1, 'x', 'argon2id')`,
    [userId]
  );
  await ensureUserAccounts(pool, userId);
  await grant(pool, {
    idempotencyKey: `xd:grant:${userId}`,
    userId,
    amount,
    businessRef: `xd-grant:${userId}`,
    actor: "test"
  });
  return userId;
}

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function openBetting(id: string) {
  createXocDiaTable({
    tableId: id,
    serverSeed: "44".repeat(32),
    clientSeed: "xd-t04"
  });
  await startXocDiaBetting(id);
}

describe("XD-T04 Xóc Đĩa betting, rebet, x2, and risk cap", () => {
  before(async () => {
    await pool.query("SELECT 1");
    bindXocDiaLedger(pool);
  });

  beforeEach(() => {
    resetXocDiaTables();
    resetXocDiaGameConfig();
  });

  after(async () => {
    resetXocDiaTables();
    resetXocDiaGameConfig();
    await closeXocDiaPublisher();
    await pool.end();
  });

  test("accepts all six doors only while the session is BETTING", async () => {
    const id = tableId("doors");
    const userId = await createUser();
    createXocDiaTable({ tableId: id, serverSeed: "44".repeat(32), clientSeed: "xd-t04" });

    await assert.rejects(
      () => placeXocDiaBet(id, { userId, door: "EVEN", amount: 10 }),
      (error: unknown) => error instanceof XocDiaBetError && error.code === "NOT_BETTING"
    );

    await startXocDiaBetting(id);
    for (const door of XOC_DIA_DOORS) {
      const placed = await placeXocDiaBet(id, { userId, door, amount: 10 });
      assert.equal(placed.accepted.door, door);
      assert.equal(placed.myBets[door], 10);
    }

    await advanceXocDiaTable(id);
    await assert.rejects(
      () => placeXocDiaBet(id, { userId, door: "EVEN", amount: 10 }),
      (error: unknown) => error instanceof XocDiaBetError && error.code === "NOT_BETTING"
    );
    assert.equal(getXocDiaTable(id).getGamePhase(), "LOCKING");
  });

  test("locks virtual xu through the ledger and rejects insufficient available xu", async () => {
    const id = tableId("lock");
    const userId = await createUser(100);
    await openBetting(id);

    const placed = await placeXocDiaBet(id, {
      userId,
      door: "ODD",
      amount: 40,
      idempotencyKey: `xd:lock:${userId}:1`
    });
    assert.equal(placed.wallet.available, "60");
    assert.equal(placed.wallet.locked, "40");
    assert.equal(placed.accepted.replayed, false);

    const replay = await placeXocDiaBet(id, {
      userId,
      door: "ODD",
      amount: 40,
      idempotencyKey: `xd:lock:${userId}:1`
    });
    assert.equal(replay.accepted.replayed, true);
    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "60");
    assert.equal(wallet.locked, "40");
    assert.equal(xocDiaPlayerBets(id, userId).ODD, 40);

    await assert.rejects(
      () => placeXocDiaBet(id, { userId, door: "EVEN", amount: 70 }),
      (error: unknown) => error instanceof XocDiaBetError && error.code === "INSUFFICIENT_AVAILABLE"
    );
    const afterReject = await getWallet(pool, userId);
    assert.equal(afterReject.available, "60");
    assert.equal(afterReject.locked, "40");
  });

  test("rebet repeats previous accepted bets and x2 doubles the current stake within caps", async () => {
    const id = tableId("rebet");
    const userId = await createUser(5_000);
    await openBetting(id);
    await placeXocDiaBet(id, { userId, door: "EVEN", amount: 20 });
    await placeXocDiaBet(id, { userId, door: "THREE_RED", amount: 30 });

    await advanceXocDiaTable(id);
    await advanceXocDiaTable(id);
    await advanceXocDiaTable(id);
    await startXocDiaBetting(id);

    const rebetted = await rebetXocDia(id, { userId });
    assert.equal(rebetted.rejected.length, 0);
    assert.equal(rebetted.myBets.EVEN, 20);
    assert.equal(rebetted.myBets.THREE_RED, 30);

    const doubled = await doubleXocDiaBets(id, { userId });
    assert.equal(doubled.rejected.length, 0);
    assert.equal(doubled.myBets.EVEN, 40);
    assert.equal(doubled.myBets.THREE_RED, 60);
  });

  test("rejects a bet that would cross the personal limit from backoffice config", async () => {
    const id = tableId("user-cap");
    const userId = await createUser();
    setXocDiaGameConfig({ userMaxEvenOdd: 50 });
    assert.equal(getXocDiaGameConfig().userMaxEvenOdd, 50);
    await openBetting(id);

    await placeXocDiaBet(id, { userId, door: "EVEN", amount: 40 });
    await assert.rejects(
      () => placeXocDiaBet(id, { userId, door: "EVEN", amount: 20 }),
      (error: unknown) => error instanceof XocDiaBetError && error.code === "USER_LIMIT"
    );
    assert.equal(xocDiaPlayerBets(id, userId).EVEN, 40);

    await placeXocDiaBet(id, { userId, door: "ODD", amount: 40 });
    const afterX2 = await doubleXocDiaBets(id, { userId, idempotencyKey: `xd:x2:${userId}` });
    assert.equal(afterX2.myBets.EVEN, 40);
    assert.ok(afterX2.rejected.some((row) => row.door === "EVEN" && row.code === "USER_LIMIT"));
  });

  test("rejects a bet that would cross the table-wide 1:12 risk cap", async () => {
    const id = tableId("table-cap");
    const first = await createUser();
    const second = await createUser();
    setXocDiaGameConfig({ tableMaxFourRed: 100, userMaxFourSame: 100 });
    await openBetting(id);

    await placeXocDiaBet(id, { userId: first, door: "FOUR_RED", amount: 60 });
    await placeXocDiaBet(id, { userId: second, door: "FOUR_RED", amount: 40 });
    await assert.rejects(
      () => placeXocDiaBet(id, { userId: first, door: "FOUR_RED", amount: 10 }),
      (error: unknown) => error instanceof XocDiaBetError && error.code === "TABLE_RISK_CAP"
    );
    assert.equal(publicXocDiaSnapshot(id).doorTotals.FOUR_RED, 100);

    await placeXocDiaBet(id, { userId: first, door: "FOUR_WHITE", amount: 10 });
    assert.equal(publicXocDiaSnapshot(id).doorTotals.FOUR_WHITE, 10);
  });

  test("public snapshot and JSON stay free of hidden coins and the server seed before OPENING", async () => {
    const id = tableId("hidden");
    const userId = await createUser();
    createXocDiaTable({ tableId: id, serverSeed: "55".repeat(32), clientSeed: "hidden" });
    await startXocDiaBetting(id);
    await placeXocDiaBet(id, { userId, door: "EVEN", amount: 10 });

    const fsm = getXocDiaTable(id);
    assert.equal(fsm.visibleCoins(), null);
    assert.equal(publicXocDiaSnapshot(id).coins, null);
    assert.equal(publicXocDiaSnapshot(id).outcome, null);

    const snapshotJson = serializePublicXocDiaSnapshot(id);
    const fsmJson = JSON.stringify(fsm);
    assert.equal(snapshotJson.includes("serverSeed\""), false);
    assert.equal(fsmJson.includes("serverSeed\""), false);
    assert.equal(snapshotJson.includes("committedCoins"), false);
    assert.equal(fsmJson.includes("committedCoins"), false);
    assert.equal(JSON.parse(snapshotJson).coins, null);
    assert.equal(JSON.parse(fsmJson).coins, null);
    assert.equal(snapshotJson.includes("55".repeat(32)), false);
    assert.equal(fsmJson.includes("55".repeat(32)), false);

    const subscriber = createClient({
      url: process.env.REDIS_URL ?? "redis://localhost:6379"
    }) as RedisClientType;
    await subscriber.connect();
    const received: string[] = [];
    await subscriber.subscribe(tableChannel(id), (message) => {
      received.push(message);
    });
    await placeXocDiaBet(id, { userId, door: "ODD", amount: 10 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await subscriber.unsubscribe(tableChannel(id));
    await subscriber.quit();

    assert.ok(received.length >= 1);
    for (const message of received) {
      assert.equal(message.includes("committedCoins"), false);
      assert.equal(message.includes("55".repeat(32)), false);
      const parsed = JSON.parse(message) as { payload: { coins: unknown; type: string } };
      assert.equal(parsed.payload.type, "xoc-dia.snapshot");
      assert.equal(parsed.payload.coins, null);
    }

    await advanceXocDiaTable(id);
    await advanceXocDiaTable(id);
    assert.equal(getXocDiaTable(id).getGamePhase(), "OPENING");
    assert.equal(publicXocDiaSnapshot(id).coins?.length, 4);
  });
});
