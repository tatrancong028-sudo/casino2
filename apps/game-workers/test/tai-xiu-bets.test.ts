import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { register } from "@casino/account";
import { ensureUserAccounts, getWallet, grant } from "@casino/ledger";
import { createPool, type DbPool } from "@casino/shared";
import WebSocket from "ws";
import { createWsGateway } from "../../ws-gateway/src/index.js";
import {
  TAI_XIU_BETTING_MS,
  TaiXiuBetError,
  TaiXiuSessionFsm,
  TaiXiuTable,
  TaiXiuTableBook,
  balanceTaiXiuBets,
  createTaiXiuHttpServer,
  createTaiXiuSessionFsm,
  taiXiuSnapshotFanout,
  type TaiXiuTableSnapshot
} from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function createUser(amount = 1000): Promise<string> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const inserted = await pool.query(
    `INSERT INTO casino.users (username, email, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`u_${suffix}`, `${suffix}@example.test`, `u_${suffix}`]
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

function assertNoSecretLeak(payload: unknown) {
  const encoded = JSON.stringify(payload);
  assert.equal(encoded.includes("\"serverSeed\":"), false);
  assert.equal(encoded.includes("\"dice\":"), false);
  assert.equal(encoded.includes("\"roll\":"), false);
  const snapshot = payload as TaiXiuTableSnapshot;
  assert.equal(snapshot.dice, undefined);
  assert.equal(snapshot.serverSeed, undefined);
  assert.equal(snapshot.result, undefined);
}

describe("TX-T04 Tài Xỉu bets and FIFO cân cửa", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("locks xu immediately through the ledger when a bet is accepted", async () => {
    const userId = await createUser();
    const table = new TaiXiuTable({
      pool,
      tableId: tableId("lock"),
      autoStart: false
    });

    const before = await getWallet(pool, userId);
    assert.equal(before.available, "1000");
    assert.equal(before.locked, "0");

    const placed = await table.placeBet({ userId, side: "TAI", amount: 200 });
    assert.equal(placed.bet.stake, 200);
    assert.equal(placed.bet.side, "TAI");
    assert.equal(placed.wallet.available, "800");
    assert.equal(placed.wallet.locked, "200");

    const after = await getWallet(pool, userId);
    assert.equal(after.available, "800");
    assert.equal(after.locked, "200");
    assert.equal(table.snapshot().taiTotal, 200);
    table.stop();
  });

  test("accepts a bet in the last betting second", async () => {
    let now = 5_000_000;
    const userId = await createUser();
    const table = new TaiXiuTable({
      pool,
      tableId: tableId("last"),
      autoStart: false,
      now: () => now
    });

    now += TAI_XIU_BETTING_MS - 1;
    assert.equal(table.snapshot().remainingMs, 1);
    const placed = await table.placeBet({ userId, side: "XIU", amount: 50 });
    assert.equal(placed.bet.side, "XIU");
    assert.equal(placed.wallet.locked, "50");
    assert.equal(table.snapshot().acceptsBets, true);
    table.stop();
  });

  test("rejects a bet once balancing starts and does not lock xu", async () => {
    let now = 6_000_000;
    const userId = await createUser();
    const table = new TaiXiuTable({
      pool,
      tableId: tableId("late"),
      autoStart: false,
      now: () => now
    });

    now += TAI_XIU_BETTING_MS;
    await assert.rejects(
      () => table.placeBet({ userId, side: "TAI", amount: 100 }),
      (error: unknown) => error instanceof TaiXiuBetError && error.code === "BETTING_CLOSED"
    );
    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "1000");
    assert.equal(wallet.locked, "0");
    assert.equal(table.snapshot().taiXiuPhase, "BALANCING");
    assert.equal(table.snapshot().acceptsBets, false);
    table.stop();
  });

  test("refunds heavier-side excess in FIFO order, including a partial last bet", async () => {
    const xiuA = await createUser();
    const xiuB = await createUser();
    const taiA = await createUser();
    const taiB = await createUser();
    const taiC = await createUser();
    let now = 7_000_000;
    const table = new TaiXiuTable({
      pool,
      tableId: tableId("fifo"),
      autoStart: false,
      now: () => now
    });

    await table.placeBet({ userId: xiuA, side: "XIU", amount: 100 });
    await table.placeBet({ userId: xiuB, side: "XIU", amount: 100 });
    await table.placeBet({ userId: taiA, side: "TAI", amount: 100 });
    await table.placeBet({ userId: taiB, side: "TAI", amount: 80 });
    await table.placeBet({ userId: taiC, side: "TAI", amount: 70 });

    now += TAI_XIU_BETTING_MS;
    const balanced = await table.tick(now);
    assert.equal(balanced.balanced, true);
    assert.equal(balanced.taiTotal, 200);
    assert.equal(balanced.xiuTotal, 200);
    assert.deepEqual(
      balanced.bets.map((bet) => [bet.side, bet.stake, bet.kept, bet.refunded]),
      [
        ["XIU", 100, 100, 0],
        ["XIU", 100, 100, 0],
        ["TAI", 100, 100, 0],
        ["TAI", 80, 80, 0],
        ["TAI", 70, 20, 50]
      ]
    );

    assert.equal((await getWallet(pool, xiuA)).locked, "100");
    assert.equal((await getWallet(pool, xiuB)).locked, "100");
    assert.equal((await getWallet(pool, taiA)).locked, "100");
    assert.equal((await getWallet(pool, taiB)).locked, "80");
    const last = await getWallet(pool, taiC);
    assert.equal(last.locked, "20");
    assert.equal(last.available, "980");
    table.stop();
  });

  test("FIFO planner matches the TX-T01 example and refunds a one-sided book", () => {
    const plan = balanceTaiXiuBets([
      { betSeq: 1, userId: "x1", side: "XIU", stake: 100 },
      { betSeq: 2, userId: "x2", side: "XIU", stake: 100 },
      { betSeq: 3, userId: "t1", side: "TAI", stake: 100 },
      { betSeq: 4, userId: "t2", side: "TAI", stake: 80 },
      { betSeq: 5, userId: "t3", side: "TAI", stake: 70 }
    ]);
    assert.equal(plan.matched, 200);
    assert.equal(plan.excess, 50);
    assert.equal(plan.heavySide, "TAI");
    assert.deepEqual(
      plan.lines.map((line) => [line.betSeq, line.kept, line.refund]),
      [
        [1, 100, 0],
        [2, 100, 0],
        [3, 100, 0],
        [4, 80, 0],
        [5, 20, 50]
      ]
    );

    const oneSide = balanceTaiXiuBets([
      { betSeq: 1, userId: "t1", side: "TAI", stake: 200 },
      { betSeq: 2, userId: "t2", side: "TAI", stake: 300 }
    ]);
    assert.equal(oneSide.matched, 0);
    assert.equal(oneSide.lines.every((line) => line.kept === 0 && line.refund === line.stake), true);
  });

  test("publishes only the Tài Xỉu snapshot and hides dice, seed, and the raw FSM", async () => {
    const published: TaiXiuTableSnapshot[] = [];
    const userId = await createUser();
    const fsm = createTaiXiuSessionFsm({ tableId: tableId("json") });
    assert.equal(fsm instanceof TaiXiuSessionFsm, true);
    const raw = JSON.stringify(fsm);
    assert.equal(raw.includes("\"serverSeed\":"), false);
    assert.equal(JSON.parse(raw).dice, undefined);

    const table = new TaiXiuTable({
      pool,
      tableId: tableId("snap"),
      autoStart: false,
      publish: (snapshot) => {
        published.push(snapshot);
      }
    });
    await table.placeBet({ userId, side: "TAI", amount: 40 });
    assert.equal(published.length > 0, true);
    for (const snapshot of published) assertNoSecretLeak(snapshot);

    const fanout = taiXiuSnapshotFanout(table.snapshot(), "test-instance");
    assert.equal(fanout.payload.type, "tai-xiu.snapshot");
    assertNoSecretLeak(fanout.payload.table);
    assert.equal(JSON.stringify(fanout).includes("\"serverSeed\":"), false);
    table.stop();
  });

  test("REST accepts a last-second bet and rejects after balancing", async () => {
    let now = 8_000_000;
    const username = `tx${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const session = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    const book = new TaiXiuTableBook({
      pool,
      autoStart: false,
      now: () => now
    });
    const server = createTaiXiuHttpServer({ pool, book, publish: async () => undefined });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("server address missing");
    const base = `http://127.0.0.1:${address.port}`;
    const id = tableId("http");

    const opened = await fetch(`${base}/games/tai-xiu/tables/${id}`, {
      headers: { authorization: `Bearer ${session.accessToken}` }
    });
    assert.equal(opened.status, 200);

    now += TAI_XIU_BETTING_MS - 1;
    const accepted = await fetch(`${base}/games/tai-xiu/tables/${id}/bets`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ side: "TAI", amount: 30, idempotencyKey: "last-second" })
    });
    assert.equal(accepted.status, 200);
    const acceptedBody = (await accepted.json()) as { wallet: { locked: string }; table: TaiXiuTableSnapshot };
    assert.equal(acceptedBody.wallet.locked, "30");
    assertNoSecretLeak(acceptedBody.table);

    now += 1;
    const rejected = await fetch(`${base}/games/tai-xiu/tables/${id}/bets`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ side: "TAI", amount: 20 })
    });
    assert.equal(rejected.status, 409);
    const rejectedBody = (await rejected.json()) as { error: string };
    assert.equal(rejectedBody.error, "BETTING_CLOSED");

    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    book.get(id)?.stop();
  });

  test("WS forwards a bet to the worker and replies without leaking dice or seed", async () => {
    const username = `ws${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const session = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    const book = new TaiXiuTableBook({ pool, autoStart: false });
    const worker = createTaiXiuHttpServer({ pool, book, publish: async () => undefined });
    await new Promise<void>((resolve) => worker.listen(0, "127.0.0.1", () => resolve()));
    const workerAddress = worker.address();
    if (!workerAddress || typeof workerAddress === "string") throw new Error("worker address missing");

    const gateway = createWsGateway({
      pool,
      redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
      gameWorkersUrl: `http://127.0.0.1:${workerAddress.port}`
    });
    await gateway.listen(0, "127.0.0.1");
    const gatewayAddress = gateway.httpServer.address();
    if (!gatewayAddress || typeof gatewayAddress === "string") throw new Error("gateway address missing");

    const socket = new WebSocket(
      `ws://127.0.0.1:${gatewayAddress.port}/?token=${encodeURIComponent(session.accessToken)}`
    );
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });

    const id = tableId("ws");
    const reply = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for tai-xiu.bet.ok")), 3000);
      socket.on("message", (data) => {
        const parsed = JSON.parse(String(data)) as Record<string, unknown>;
        if (parsed.type === "tai-xiu.bet.ok" || parsed.type === "tai-xiu.bet.error") {
          clearTimeout(timer);
          resolve(parsed);
        }
      });
      socket.send(JSON.stringify({ type: "tai-xiu.bet", tableId: id, side: "XIU", amount: 40 }));
    });

    assert.equal(reply.type, "tai-xiu.bet.ok");
    const wallet = reply.wallet as { locked: string };
    assert.equal(wallet.locked, "40");
    assertNoSecretLeak(reply.table);

    socket.close();
    await gateway.shutdown();
    await new Promise<void>((resolve, reject) => {
      worker.close((error) => (error ? reject(error) : resolve()));
    });
    book.get(id)?.stop();
  });
});
