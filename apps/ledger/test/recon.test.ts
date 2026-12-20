import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { DbPool } from "@casino/shared";
import {
  cacheWalletSnapshot,
  closeRedis,
  getWallet,
  lockFunds,
  readWalletCache,
  reconcileLedger,
  runReconciliation
} from "../src/index.js";
import { createFundedUser, createTestPool } from "./helpers.js";

process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createTestPool();

describe("ledger reconciliation", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
    await closeRedis();
  });

  test("passes when debit equals credit and caches match the ledger", async () => {
    const userId = await createFundedUser(pool);
    await lockFunds(pool, {
      idempotencyKey: `test:lock:${userId}:recon-ok`,
      userId,
      amount: 120,
      businessRef: "recon-ok",
      actor: "test"
    });
    const wallet = await getWallet(pool, userId);
    await cacheWalletSnapshot(wallet);
    const cached = await readWalletCache(userId);
    assert.equal(cached?.available, wallet.available);
    assert.equal(cached?.locked, wallet.locked);

    const report = await reconcileLedger(pool);
    assert.equal(report.debitTotal, report.creditTotal);
    assert.equal(report.ok, true, JSON.stringify(report.mismatches));
  });

  test("alerts when wallet cache drifts from the ledger", async () => {
    const userId = await createFundedUser(pool);
    const beforeWallet = await getWallet(pool, userId);
    await pool.query(
      `UPDATE casino.wallets
       SET available_balance = available_balance + 7
       WHERE user_id = $1`,
      [userId]
    );

    try {
      const report = await runReconciliation(pool);
      assert.equal(report.ok, false);
      assert.equal(
        report.mismatches.some(
          (mismatch) => mismatch.kind === "WALLET_CACHE" && mismatch.detail.userId === userId
        ),
        true
      );
    } finally {
      await pool.query(
        `UPDATE casino.wallets
         SET available_balance = $2
         WHERE user_id = $1`,
        [userId, beforeWallet.available]
      );
    }

    const restored = await reconcileLedger(pool);
    assert.equal(restored.ok, true, JSON.stringify(restored.mismatches));
  });

  test("alerts when Redis wallet cache drifts from the snapshot", async () => {
    const userId = await createFundedUser(pool);
    const wallet = await getWallet(pool, userId);
    await cacheWalletSnapshot({
      ...wallet,
      available: String(Number(wallet.available) + 3)
    });

    try {
      const report = await runReconciliation(pool);
      assert.equal(report.ok, false);
      assert.equal(
        report.mismatches.some(
          (mismatch) => mismatch.kind === "REDIS_CACHE" && mismatch.detail.userId === userId
        ),
        true
      );
    } finally {
      await cacheWalletSnapshot(wallet);
    }
  });
});
