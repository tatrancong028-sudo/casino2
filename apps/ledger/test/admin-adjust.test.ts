import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { adminAdjust, LedgerError } from "../src/index.ts";

const databaseUrl = process.env.DATABASE_URL;

async function seedPlayer(pool: pg.Pool, username: string): Promise<string> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [username, username]
  );
  const userId = inserted.rows[0]?.id;
  assert.ok(userId);
  return userId;
}

test("ADMIN_ADJUST credits and debits xu through the double-entry ledger", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for ledger adjustment");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const userId = await seedPlayer(pool, `adj_${suffix}`);
  const creditKey = `admin:adjust:credit:${userId}`;
  const debitKey = `admin:adjust:debit:${userId}`;

  try {
    await assert.rejects(
      () =>
        adminAdjust(pool, {
          idempotencyKey: "",
          userId,
          direction: "credit",
          amount: 100,
          businessRef: "missing-key",
          actor: "tester"
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "IDEMPOTENCY_KEY_REQUIRED"
    );

    const credited = await adminAdjust(pool, {
      idempotencyKey: creditKey,
      userId,
      direction: "credit",
      amount: 250,
      businessRef: `admin-adjust:${userId}:credit`,
      actor: "tester"
    });
    assert.equal(credited.replayed, false);
    assert.equal(credited.operation, "ADMIN_ADJUST");
    assert.equal(credited.wallet.available, "250");
    assert.equal(credited.wallet.locked, "0");

    const replay = await adminAdjust(pool, {
      idempotencyKey: creditKey,
      userId,
      direction: "credit",
      amount: 250,
      businessRef: `admin-adjust:${userId}:credit`,
      actor: "tester"
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.journalId, credited.journalId);
    assert.equal(replay.wallet.available, "250");

    await assert.rejects(
      () =>
        adminAdjust(pool, {
          idempotencyKey: creditKey,
          userId,
          direction: "credit",
          amount: 10,
          businessRef: `admin-adjust:${userId}:credit`,
          actor: "tester"
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "IDEMPOTENCY_CONFLICT"
    );

    const debited = await adminAdjust(pool, {
      idempotencyKey: debitKey,
      userId,
      direction: "debit",
      amount: 40,
      businessRef: `admin-adjust:${userId}:debit`,
      actor: "tester"
    });
    assert.equal(debited.wallet.available, "210");

    await assert.rejects(
      () =>
        adminAdjust(pool, {
          idempotencyKey: `admin:adjust:over:${userId}`,
          userId,
          direction: "debit",
          amount: 9999,
          businessRef: `admin-adjust:${userId}:over`,
          actor: "tester"
        }),
      (error: unknown) => error instanceof LedgerError && error.code === "INSUFFICIENT_FUNDS"
    );

    const journals = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n
         FROM casino.ledger_journals
        WHERE operation = 'ADMIN_ADJUST' AND actor = 'tester'
          AND business_ref LIKE $1`,
      [`admin-adjust:${userId}:%`]
    );
    assert.equal(journals.rows[0]?.n, "2");

    const unbalanced = await pool.query<{ delta: string }>(
      `SELECT (
          COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount ELSE 0 END), 0)
          - COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount ELSE 0 END), 0)
        )::text AS delta
         FROM casino.ledger_entries e
         JOIN casino.ledger_journals j
           ON j.id = e.journal_id AND j.created_at = e.created_at
        WHERE j.id = $1`,
      [credited.journalId]
    );
    assert.equal(unbalanced.rows[0]?.delta, "0");
  } finally {
    await pool.query(`DELETE FROM casino.ledger_idempotency WHERE idempotency_key LIKE $1`, [
      `admin:adjust:%:${userId}`
    ]);
    await pool.query(
      `DELETE FROM casino.ledger_entries
        WHERE journal_id IN (
          SELECT id FROM casino.ledger_journals WHERE business_ref LIKE $1
        )`,
      [`admin-adjust:${userId}:%`]
    );
    await pool.query(`DELETE FROM casino.ledger_journals WHERE business_ref LIKE $1`, [
      `admin-adjust:${userId}:%`
    ]);
    await pool.query(`DELETE FROM casino.ledger_accounts WHERE owner_user_id = $1`, [userId]);
    await pool.query(`DELETE FROM casino.wallets WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM casino.users WHERE id = $1`, [userId]);
    await pool.end();
  }
});
