import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type DbPool } from "@casino/shared";
import { closeRedis, ensureUserAccounts, getWallet, grant } from "@casino/ledger";
import { LottoTicketError, cancelTicket, placeTicket } from "../src/lotto.ts";
import { ictDate } from "../src/lotto/timezone.ts";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

async function createFundedUser(amount = 1_000_000): Promise<string> {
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

async function insertNorthPeriod(cutoffAt: Date): Promise<string> {
  const opensAt = new Date(cutoffAt.getTime() - 8 * 60 * 60 * 1000);
  const drawAt = new Date(cutoffAt.getTime() + 10 * 60 * 1000);
  const inserted = await pool.query(
    `INSERT INTO casino.lotto_periods (product, period_key, status, opens_at, cutoff_at, draw_at)
     VALUES ('NORTH', $1, 'OPEN', $2, $3, $4)
     RETURNING id`,
    [`t-${randomUUID()}`, opensAt.toISOString(), cutoffAt.toISOString(), drawAt.toISOString()]
  );
  return inserted.rows[0].id as string;
}

describe("lotto tickets", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await closeRedis();
    await pool.end();
  });

  test("places one ticket with many numbers and bet types and locks xu", async () => {
    const cutoff = ictDate(2026, 12, 20, 18, 5, 0, 0);
    const now = ictDate(2026, 12, 20, 10, 0, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    const before = await getWallet(pool, userId);

    const ticket = await placeTicket(
      pool,
      {
        userId,
        periodId,
        idempotencyKey: `multi-${userId}`,
        lines: [
          { betType: "BAO_LO_2", numbers: ["45", "12"], points: 2 },
          { betType: "DE_DUOI", numbers: ["45"], points: 5 },
          { betType: "XIEN_2", numbers: ["45", "12"], points: 1 }
        ]
      },
      now
    );

    assert.equal(ticket.status, "accepted");
    assert.equal(ticket.lines.length, 3);
    assert.deepEqual(ticket.lines[0]?.numbers, ["45", "12"]);
    // Bắc Bao lô 2: 2.300 × 2 điểm × 2 số = 9.200; Đề 100 × 5 = 500; Xiên 100 × 1 = 100
    assert.equal(ticket.stakeAmount, "9800");
    const after = await getWallet(pool, userId);
    assert.equal(BigInt(after.available), BigInt(before.available) - 9800n);
    assert.equal(BigInt(after.locked), BigInt(before.locked) + 9800n);
    assert.ok(ticket.lockJournalId);
  });

  test("rejects number 7 without a leading zero", async () => {
    const cutoff = ictDate(2026, 12, 21, 18, 5, 0, 0);
    const now = ictDate(2026, 12, 21, 10, 0, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    await assert.rejects(
      () =>
        placeTicket(
          pool,
          {
            userId,
            periodId,
            idempotencyKey: `fmt-${userId}`,
            lines: [{ betType: "DE_DUOI", numbers: ["7"], points: 1 }]
          },
          now
        ),
      (error: unknown) => error instanceof LottoTicketError && error.code === "NUMBER_FORMAT"
    );
  });

  test("rejects points over the per-number cap", async () => {
    const cutoff = ictDate(2026, 12, 22, 18, 5, 0, 0);
    const now = ictDate(2026, 12, 22, 10, 0, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    await placeTicket(
      pool,
      {
        userId,
        periodId,
        idempotencyKey: `cap-ok-${userId}`,
        lines: [{ betType: "BAO_LO_2", numbers: ["45"], points: 100 }]
      },
      now
    );
    await assert.rejects(
      () =>
        placeTicket(
          pool,
          {
            userId,
            periodId,
            idempotencyKey: `cap-over-${userId}`,
            lines: [{ betType: "BAO_LO_2", numbers: ["45"], points: 1 }]
          },
          now
        ),
      (error: unknown) => error instanceof LottoTicketError && error.code === "USER_NUMBER_CAP"
    );
  });

  test("rejects a new ticket at cut-off", async () => {
    const cutoff = ictDate(2026, 12, 23, 18, 5, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    await assert.rejects(
      () =>
        placeTicket(
          pool,
          {
            userId,
            periodId,
            idempotencyKey: `cut-place-${userId}`,
            lines: [{ betType: "DE_DUOI", numbers: ["45"], points: 1 }]
          },
          cutoff
        ),
      (error: unknown) => error instanceof LottoTicketError && error.code === "CUTOFF"
    );
  });

  test("rejects cancel after cut-off and keeps locked xu", async () => {
    const before = ictDate(2026, 12, 24, 18, 4, 0, 0);
    const cutoff = ictDate(2026, 12, 24, 18, 5, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    const ticket = await placeTicket(
      pool,
      {
        userId,
        periodId,
        idempotencyKey: `cut-cancel-${userId}`,
        lines: [{ betType: "DE_DAU", numbers: ["12"], points: 2 }]
      },
      before
    );
    const locked = await getWallet(pool, userId);

    await assert.rejects(
      () => cancelTicket(pool, { ticketId: ticket.id, userId }, cutoff),
      (error: unknown) => error instanceof LottoTicketError && error.code === "CUTOFF"
    );

    const still = await getWallet(pool, userId);
    assert.equal(still.available, locked.available);
    assert.equal(still.locked, locked.locked);
    const row = await pool.query(`SELECT status FROM casino.lotto_tickets WHERE id = $1`, [ticket.id]);
    assert.equal(row.rows[0].status, "accepted");
  });

  test("cancels before cut-off and refunds locked xu", async () => {
    const cutoff = ictDate(2026, 12, 25, 18, 5, 0, 0);
    const now = ictDate(2026, 12, 25, 11, 0, 0, 0);
    const userId = await createFundedUser();
    const periodId = await insertNorthPeriod(cutoff);
    const before = await getWallet(pool, userId);
    const ticket = await placeTicket(
      pool,
      {
        userId,
        periodId,
        idempotencyKey: `cancel-ok-${userId}`,
        lines: [{ betType: "BA_CANG", numbers: ["123"], points: 1 }]
      },
      now
    );
    const cancelled = await cancelTicket(pool, { ticketId: ticket.id, userId }, now);
    assert.equal(cancelled.status, "cancelled");
    const after = await getWallet(pool, userId);
    assert.equal(after.available, before.available);
    assert.equal(after.locked, before.locked);
  });
});
