import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { DbPool } from "@casino/shared";
import { closeRedis, getWallet, LedgerError, lockFunds } from "../src/index.js";
import { createFundedUser, createTestPool } from "./helpers.js";

const pool: DbPool = createTestPool(40);

describe("double spending concurrency", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
    await closeRedis();
  });

  test("100 concurrent bets on one account never make the balance negative", async () => {
    const userId = await createFundedUser(pool, 1000);
    const stake = 20n;
    let watching = true;
    const samples: { available: bigint; locked: bigint }[] = [];

    const watcher = (async () => {
      while (watching) {
        const wallet = await getWallet(pool, userId);
        const available = BigInt(wallet.available);
        const locked = BigInt(wallet.locked);
        samples.push({ available, locked });
        assert.equal(available >= 0n, true);
        assert.equal(locked >= 0n, true);
        assert.equal(available + locked, 1000n);
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    })();

    const attempts = await Promise.allSettled(
      Array.from({ length: 100 }, (_, index) =>
        lockFunds(pool, {
          idempotencyKey: `test:lock:${userId}:burst:${index}`,
          userId,
          amount: Number(stake),
          businessRef: `burst:${index}`,
          actor: "test"
        })
      )
    );
    watching = false;
    await watcher;

    const fulfilled = attempts.filter((item) => item.status === "fulfilled");
    const rejected = attempts.filter((item) => item.status === "rejected");
    assert.equal(fulfilled.length, 50);
    assert.equal(rejected.length, 50);
    for (const item of rejected) {
      const reason = (item as PromiseRejectedResult).reason;
      assert.equal(reason instanceof LedgerError, true);
      assert.equal(reason.code, "INSUFFICIENT_AVAILABLE");
    }

    const wallet = await getWallet(pool, userId);
    assert.equal(wallet.available, "0");
    assert.equal(wallet.locked, "1000");
    assert.equal(samples.length > 0, true);
    for (const sample of samples) {
      assert.equal(sample.available >= 0n, true);
      assert.equal(sample.locked >= 0n, true);
    }

    const extra = await Promise.allSettled(
      Array.from({ length: 100 }, (_, index) =>
        lockFunds(pool, {
          idempotencyKey: `test:lock:${userId}:burst-empty:${index}`,
          userId,
          amount: 20,
          businessRef: `burst-empty:${index}`,
          actor: "test"
        })
      )
    );
    assert.equal(extra.every((item) => item.status === "rejected"), true);
    const afterEmpty = await getWallet(pool, userId);
    assert.equal(afterEmpty.available, "0");
    assert.equal(afterEmpty.locked, "1000");
  });
});
