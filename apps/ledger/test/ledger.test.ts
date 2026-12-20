import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, withTransaction, type DbPool } from "@casino/shared";
import {
  closeRedis,
  ensureUserAccounts,
  getWallet,
  grant,
  LedgerError,
  lockFunds,
  refund,
  settleLoss,
  settleWin
} from "../src/index.js";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

async function createUser(): Promise<string> {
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
    amount: 1000,
    businessRef: `test-grant:${userId}`,
    actor: "test"
  });
  return userId;
}

describe("ledger engine", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
    await closeRedis();
  });

  test("rejects a missing idempotency key", async () => {
    const userId = await createUser();
    await assert.rejects(
      () =>
        lockFunds(pool, {
          idempotencyKey: "",
          userId,
          amount: 100,
          businessRef: "hand-1",
          actor: "test"
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "IDEMPOTENCY_KEY_REQUIRED"
    );
  });

  test("locks, refunds, and settles without going negative", async () => {
    const userId = await createUser();

    const locked = await lockFunds(pool, {
      idempotencyKey: `test:lock:${userId}:1`,
      userId,
      amount: 200,
      businessRef: "hand-lock",
      actor: "test"
    });
    assert.equal(locked.replayed, false);
    assert.equal(locked.wallet.available, "800");
    assert.equal(locked.wallet.locked, "200");

    const refunded = await refund(pool, {
      idempotencyKey: `test:refund:${userId}:1`,
      userId,
      amount: 50,
      businessRef: "hand-refund",
      actor: "test"
    });
    assert.equal(refunded.wallet.available, "850");
    assert.equal(refunded.wallet.locked, "150");

    const lost = await settleLoss(pool, {
      idempotencyKey: `test:loss:${userId}:1`,
      userId,
      amount: 50,
      businessRef: "hand-loss",
      actor: "test"
    });
    assert.equal(lost.wallet.available, "850");
    assert.equal(lost.wallet.locked, "100");

    await lockFunds(pool, {
      idempotencyKey: `test:lock:${userId}:2`,
      userId,
      amount: 100,
      businessRef: "hand-win-lock",
      actor: "test"
    });

    const won = await settleWin(pool, {
      idempotencyKey: `test:win:${userId}:1`,
      userId,
      stake: 100,
      payout: 200,
      businessRef: "hand-win",
      actor: "test"
    });
    assert.equal(won.wallet.available, "950");
    assert.equal(won.wallet.locked, "100");

    const wallet = await getWallet(pool, userId);
    assert.equal(Number(wallet.available) >= 0, true);
    assert.equal(Number(wallet.locked) >= 0, true);
  });

  test("replays the same idempotency key and rejects a changed payload", async () => {
    const userId = await createUser();
    const command = {
      idempotencyKey: `test:lock:${userId}:replay`,
      userId,
      amount: 100,
      businessRef: "hand-replay",
      actor: "test"
    };
    const first = await lockFunds(pool, command);
    const second = await lockFunds(pool, command);
    assert.equal(second.replayed, true);
    assert.equal(second.journalId, first.journalId);
    assert.equal(second.wallet.available, "900");
    assert.equal(second.wallet.locked, "100");

    await assert.rejects(
      () => lockFunds(pool, { ...command, amount: 150 }),
      (error: unknown) => error instanceof LedgerError && error.code === "IDEMPOTENCY_CONFLICT"
    );

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "900");
    assert.equal(wallet.locked, "100");
  });

  test("concurrent locks cannot overdraw available balance", async () => {
    const userId = await createUser();
    const attempts = await Promise.allSettled([
      lockFunds(pool, {
        idempotencyKey: `test:lock:${userId}:a`,
        userId,
        amount: 800,
        businessRef: "hand-a",
        actor: "test"
      }),
      lockFunds(pool, {
        idempotencyKey: `test:lock:${userId}:b`,
        userId,
        amount: 800,
        businessRef: "hand-b",
        actor: "test"
      })
    ]);

    const fulfilled = attempts.filter((item) => item.status === "fulfilled");
    const rejected = attempts.filter((item) => item.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const reason = (rejected[0] as PromiseRejectedResult).reason;
    assert.equal(reason instanceof LedgerError, true);
    assert.equal(reason.code, "INSUFFICIENT_AVAILABLE");

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "200");
    assert.equal(wallet.locked, "800");
  });

  test("cannot refund more than locked", async () => {
    const userId = await createUser();
    await lockFunds(pool, {
      idempotencyKey: `test:lock:${userId}:refund-limit`,
      userId,
      amount: 100,
      businessRef: "hand-limit",
      actor: "test"
    });
    await assert.rejects(
      () =>
        refund(pool, {
          idempotencyKey: `test:refund:${userId}:too-much`,
          userId,
          amount: 150,
          businessRef: "hand-limit",
          actor: "test"
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "INSUFFICIENT_LOCKED"
    );
    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.locked, "100");
    assert.equal(wallet.available, "900");
  });

  test("journal debit total equals credit total", async () => {
    const userId = await createUser();
    const result = await lockFunds(pool, {
      idempotencyKey: `test:lock:${userId}:balance`,
      userId,
      amount: 120,
      businessRef: "hand-balance",
      actor: "test"
    });
    const sums = await withTransaction(pool, async (client) => {
      return client.query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE side = 'debit'), 0)::text AS debit,
           COALESCE(SUM(amount) FILTER (WHERE side = 'credit'), 0)::text AS credit
         FROM ledger_entries
         WHERE journal_id = $1`,
        [result.journalId]
      );
    });
    assert.equal(sums.rows[0].debit, sums.rows[0].credit);
  });
});
