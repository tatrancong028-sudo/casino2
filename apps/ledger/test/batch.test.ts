import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { withTransaction, type DbPool } from "@casino/shared";
import {
  closeRedis,
  getWallet,
  LedgerError,
  lockFunds,
  reconcileLedger,
  settleBatch
} from "../src/index.js";
import { createFundedUser, createTestPool } from "./helpers.js";

const pool: DbPool = createTestPool(20);

describe("batch settlement", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
    await closeRedis();
  });

  test("settles a crowded round with bulk writes and stays balanced", async () => {
    const users = await Promise.all(Array.from({ length: 12 }, () => createFundedUser(pool)));
    for (const [index, userId] of users.entries()) {
      await lockFunds(pool, {
        idempotencyKey: `tai-xiu:lock:batch-round:${userId}:1`,
        userId,
        amount: 100,
        businessRef: `tai-xiu:batch-round:${index}`,
        actor: "test"
      });
    }

    const items = users.map((userId, index) => {
      if (index % 3 === 0) {
        return {
          idempotencyKey: `tai-xiu:settle:batch-round:${userId}`,
          userId,
          businessRef: `tai-xiu:batch-round:${index}`,
          outcome: "win" as const,
          stake: 100,
          payout: 200
        };
      }
      if (index % 3 === 1) {
        return {
          idempotencyKey: `tai-xiu:settle:batch-round:${userId}`,
          userId,
          businessRef: `tai-xiu:batch-round:${index}`,
          outcome: "loss" as const,
          amount: 100
        };
      }
      return {
        idempotencyKey: `xoc-dia:settle:batch-round:${userId}`,
        userId,
        businessRef: `xoc-dia:batch-round:${index}`,
        outcome: "refund" as const,
        amount: 100
      };
    });

    const first = await settleBatch(pool, {
      actor: "tai-xiu-worker",
      gameCode: "tai-xiu",
      chunkSize: 5,
      items
    });
    assert.equal(first.chunks, 3);
    assert.equal(first.settled, 12);
    assert.equal(first.replayed, 0);

    for (const [index, userId] of users.entries()) {
      const wallet = await getWallet(pool, userId);
      if (index % 3 === 0) {
        assert.equal(wallet.available, "1100");
        assert.equal(wallet.locked, "0");
      } else if (index % 3 === 1) {
        assert.equal(wallet.available, "900");
        assert.equal(wallet.locked, "0");
      } else {
        assert.equal(wallet.available, "1000");
        assert.equal(wallet.locked, "0");
      }
    }

    const replay = await settleBatch(pool, {
      actor: "tai-xiu-worker",
      gameCode: "tai-xiu",
      chunkSize: 5,
      items
    });
    assert.equal(replay.settled, 0);
    assert.equal(replay.replayed, 12);
    assert.equal(replay.results[0].journalId, first.results[0].journalId);

    const report = await reconcileLedger(pool);
    assert.equal(report.ok, true, JSON.stringify(report.mismatches));
    assert.equal(report.debitTotal, report.creditTotal);
  });

  test("rejects a reused batch key with a different payload", async () => {
    const userId = await createFundedUser(pool);
    await lockFunds(pool, {
      idempotencyKey: `lo-de:lock:${userId}:1`,
      userId,
      amount: 50,
      businessRef: `lo-de:${userId}`,
      actor: "test"
    });
    const item = {
      idempotencyKey: `lo-de:settle:${userId}:1`,
      userId,
      businessRef: `lo-de:${userId}`,
      outcome: "loss" as const,
      amount: 50
    };
    await settleBatch(pool, { actor: "lo-de-worker", gameCode: "lo-de", items: [item] });
    await assert.rejects(
      () =>
        settleBatch(pool, {
          actor: "lo-de-worker",
          gameCode: "lo-de",
          items: [{ ...item, amount: 40 }]
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "IDEMPOTENCY_CONFLICT"
    );
    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.locked, "0");
    assert.equal(wallet.available, "950");
  });

  test("settles two doors for the same user in one chunk", async () => {
    const userId = await createFundedUser(pool);
    await lockFunds(pool, {
      idempotencyKey: `xoc-dia:lock:${userId}:chan`,
      userId,
      amount: 80,
      businessRef: `xoc-dia:${userId}:chan`,
      actor: "test"
    });
    await lockFunds(pool, {
      idempotencyKey: `xoc-dia:lock:${userId}:do`,
      userId,
      amount: 40,
      businessRef: `xoc-dia:${userId}:do`,
      actor: "test"
    });

    const result = await settleBatch(pool, {
      actor: "xoc-dia-worker",
      gameCode: "xoc-dia",
      items: [
        {
          idempotencyKey: `xoc-dia:settle:${userId}:chan`,
          userId,
          businessRef: `xoc-dia:${userId}:chan`,
          outcome: "win",
          stake: 80,
          payout: 160
        },
        {
          idempotencyKey: `xoc-dia:settle:${userId}:do`,
          userId,
          businessRef: `xoc-dia:${userId}:do`,
          outcome: "loss",
          amount: 40
        }
      ]
    });
    assert.equal(result.settled, 2);
    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "1040");
    assert.equal(wallet.locked, "0");

    const sums = await withTransaction(pool, async (client) => {
      return client.query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE side = 'debit'), 0)::text AS debit,
           COALESCE(SUM(amount) FILTER (WHERE side = 'credit'), 0)::text AS credit
         FROM ledger_entries
         WHERE journal_id = ANY($1::uuid[])`,
        [result.results.map((row) => row.journalId)]
      );
    });
    assert.equal(sums.rows[0].debit, sums.rows[0].credit);
  });
});
