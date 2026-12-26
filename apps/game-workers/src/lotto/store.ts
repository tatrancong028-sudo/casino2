import type { DbClient, DbPool } from "@casino/shared";
import { windowsToEnsure, type LottoProduct } from "./schedule.js";
import type { LottoPeriodStatus } from "./periods.js";

export type StoredPeriod = {
  id: string;
  product: LottoProduct;
  periodKey: string;
  status: LottoPeriodStatus;
  opensAt: Date;
  cutoffAt: Date;
  drawAt: Date;
};

export type StoredTicketLine = {
  lineNo: number;
  betType: string;
  numbers: string[];
  points: number;
  unitPrice: string;
  stakeAmount: string;
};

export type StoredTicket = {
  id: string;
  periodId: string;
  userId: string;
  station: string;
  ticketSeq: number;
  status: string;
  stakeAmount: string;
  idempotencyKey: string | null;
  lockJournalId: string | null;
  refundJournalId: string | null;
  createdAt: string;
  cancelledAt: string | null;
  lines: StoredTicketLine[];
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function mapPeriod(row: Record<string, unknown>): StoredPeriod {
  return {
    id: String(row.id),
    product: row.product as LottoProduct,
    periodKey: String(row.period_key),
    status: row.status as LottoPeriodStatus,
    opensAt: asDate(row.opens_at as Date | string),
    cutoffAt: asDate(row.cutoff_at as Date | string),
    drawAt: asDate(row.draw_at as Date | string)
  };
}

export async function ensureLottoPeriods(pool: DbPool, now: Date): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SET search_path TO casino, public");
    for (const window of windowsToEnsure(now)) {
      await client.query(
        `INSERT INTO lotto_periods (product, period_key, status, opens_at, cutoff_at, draw_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (product, period_key) DO NOTHING`,
        [
          window.product,
          window.periodKey,
          now.getTime() < window.cutoffAt.getTime() ? "OPEN" : "CUTOFF",
          window.opensAt.toISOString(),
          window.cutoffAt.toISOString(),
          window.drawAt.toISOString()
        ]
      );
    }
    await client.query(
      `UPDATE lotto_periods
       SET status = 'CUTOFF', updated_at = now()
       WHERE status = 'OPEN' AND cutoff_at <= $1`,
      [now.toISOString()]
    );
  } finally {
    client.release();
  }
}

export async function listOpenPeriods(pool: DbPool, now: Date): Promise<StoredPeriod[]> {
  await ensureLottoPeriods(pool, now);
  const result = await pool.query(
    `SELECT id, product, period_key, status, opens_at, cutoff_at, draw_at
     FROM casino.lotto_periods
     WHERE status = 'OPEN' AND opens_at <= $1 AND cutoff_at > $1
     ORDER BY draw_at, product`,
    [now.toISOString()]
  );
  return result.rows.map((row) => mapPeriod(row));
}

export async function loadPeriodForUpdate(client: DbClient, periodId: string): Promise<StoredPeriod | null> {
  const result = await client.query(
    `SELECT id, product, period_key, status, opens_at, cutoff_at, draw_at
     FROM lotto_periods
     WHERE id = $1
     FOR UPDATE`,
    [periodId]
  );
  if (result.rowCount !== 1) return null;
  return mapPeriod(result.rows[0]);
}

export async function markPeriodCutoff(client: DbClient, periodId: string): Promise<void> {
  await client.query(
    `UPDATE lotto_periods
     SET status = 'CUTOFF', updated_at = now()
     WHERE id = $1 AND status = 'OPEN'`,
    [periodId]
  );
}

export async function loadTicket(pool: DbPool, ticketId: string): Promise<StoredTicket | null> {
  const ticket = await pool.query(
    `SELECT id, period_id, user_id, station, ticket_seq, status, stake_amount::text,
            idempotency_key, lock_journal_id, refund_journal_id,
            created_at::text, cancelled_at::text
     FROM casino.lotto_tickets
     WHERE id = $1`,
    [ticketId]
  );
  if (ticket.rowCount !== 1) return null;
  return hydrateTicket(pool, ticket.rows[0]);
}

export async function loadTicketForUpdate(client: DbClient, ticketId: string): Promise<StoredTicket | null> {
  const ticket = await client.query(
    `SELECT id, period_id, user_id, station, ticket_seq, status, stake_amount::text,
            idempotency_key, lock_journal_id, refund_journal_id,
            created_at::text, cancelled_at::text
     FROM lotto_tickets
     WHERE id = $1
     FOR UPDATE`,
    [ticketId]
  );
  if (ticket.rowCount !== 1) return null;
  return hydrateTicket(client, ticket.rows[0]);
}

export async function findTicketByIdempotency(
  pool: DbPool,
  userId: string,
  idempotencyKey: string
): Promise<StoredTicket | null> {
  const ticket = await pool.query(
    `SELECT id, period_id, user_id, station, ticket_seq, status, stake_amount::text,
            idempotency_key, lock_journal_id, refund_journal_id,
            created_at::text, cancelled_at::text
     FROM casino.lotto_tickets
     WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, idempotencyKey]
  );
  if (ticket.rowCount !== 1) return null;
  return hydrateTicket(pool, ticket.rows[0]);
}

async function hydrateTicket(
  queryable: DbPool | DbClient,
  row: Record<string, unknown>
): Promise<StoredTicket> {
  const lines = await queryable.query(
    `SELECT line_no, bet_type, numbers, points, unit_price::text, stake_amount::text
     FROM casino.lotto_ticket_lines
     WHERE ticket_id = $1
     ORDER BY line_no`,
    [row.id]
  );
  return {
    id: String(row.id),
    periodId: String(row.period_id),
    userId: String(row.user_id),
    station: String(row.station),
    ticketSeq: Number(row.ticket_seq),
    status: String(row.status),
    stakeAmount: String(row.stake_amount),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    lockJournalId: row.lock_journal_id ? String(row.lock_journal_id) : null,
    refundJournalId: row.refund_journal_id ? String(row.refund_journal_id) : null,
    createdAt: String(row.created_at),
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    lines: lines.rows.map((line) => ({
      lineNo: Number(line.line_no),
      betType: String(line.bet_type),
      numbers: line.numbers as string[],
      points: Number(line.points),
      unitPrice: String(line.unit_price),
      stakeAmount: String(line.stake_amount)
    }))
  };
}
