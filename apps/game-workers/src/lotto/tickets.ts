import { withTransaction, type DbClient, type DbPool } from "@casino/shared";
import { getWallet, lockFunds, refund, LedgerError } from "@casino/ledger";
import {
  GLOBAL_NUMBER_CAP,
  USER_NUMBER_CAP,
  USER_PERIOD_CAP,
  parseTicketLines,
  resolveStation,
  type ParsedLine,
  type LottoBetType
} from "./catalog.js";
import { LottoTicketError } from "./errors.js";
import { isBeforeCutoff } from "./schedule.js";
import {
  ensureLottoPeriods,
  findTicketByIdempotency,
  loadPeriodForUpdate,
  loadTicket,
  loadTicketForUpdate,
  markPeriodCutoff,
  type StoredTicket
} from "./store.js";

export type PlaceTicketInput = {
  userId: string;
  periodId: string;
  station?: unknown;
  idempotencyKey: string;
  lines: unknown;
};

export type TicketResult = StoredTicket & {
  wallet: {
    available: string;
    locked: string;
  };
  replayed: boolean;
};

function requireIdempotencyKey(value: string): string {
  const key = value.trim();
  if (!key) {
    throw new LottoTicketError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency key is required");
  }
  if (key.length > 128) {
    throw new LottoTicketError("IDEMPOTENCY_KEY_INVALID", "Idempotency key is too long");
  }
  return key;
}

function periodOpen(status: string, cutoffAt: Date, now: Date): boolean {
  return status === "OPEN" && isBeforeCutoff(now, cutoffAt);
}

async function nextTicketSeq(client: DbClient, periodId: string, userId: string): Promise<number> {
  const result = await client.query(
    `SELECT COALESCE(MAX(ticket_seq), 0) + 1 AS seq
     FROM lotto_tickets
     WHERE period_id = $1 AND user_id = $2`,
    [periodId, userId]
  );
  return Number(result.rows[0].seq);
}

async function readUserNumberPoints(
  client: DbClient,
  periodId: string,
  userId: string,
  betType: LottoBetType,
  numberKey: string
): Promise<number> {
  const result = await client.query(
    `SELECT points FROM lotto_user_exposure
     WHERE period_id = $1 AND user_id = $2 AND bet_type = $3 AND number_key = $4
     FOR UPDATE`,
    [periodId, userId, betType, numberKey]
  );
  return result.rowCount === 1 ? Number(result.rows[0].points) : 0;
}

async function readUserPeriodPoints(
  client: DbClient,
  periodId: string,
  userId: string,
  betType: LottoBetType
): Promise<number> {
  const result = await client.query(
    `SELECT points FROM lotto_user_period_points
     WHERE period_id = $1 AND user_id = $2 AND bet_type = $3
     FOR UPDATE`,
    [periodId, userId, betType]
  );
  return result.rowCount === 1 ? Number(result.rows[0].points) : 0;
}

async function readGlobalPoints(
  client: DbClient,
  periodId: string,
  station: string,
  betType: LottoBetType,
  numberKey: string
): Promise<number> {
  const result = await client.query(
    `SELECT points FROM lotto_global_exposure
     WHERE period_id = $1 AND station = $2 AND bet_type = $3 AND number_key = $4
     FOR UPDATE`,
    [periodId, station, betType, numberKey]
  );
  return result.rowCount === 1 ? Number(result.rows[0].points) : 0;
}

async function addExposure(
  client: DbClient,
  periodId: string,
  userId: string,
  station: string,
  lines: ParsedLine[],
  direction: 1 | -1
): Promise<void> {
  const periodAdds = new Map<LottoBetType, number>();
  for (const line of lines) {
    for (const stake of line.stakes) {
      const delta = stake.points * direction;
      periodAdds.set(line.betType, (periodAdds.get(line.betType) ?? 0) + delta);
      await client.query(
        `INSERT INTO lotto_user_exposure (period_id, user_id, bet_type, number_key, points)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (period_id, user_id, bet_type, number_key)
         DO UPDATE SET points = lotto_user_exposure.points + EXCLUDED.points`,
        [periodId, userId, line.betType, stake.numberKey, Math.max(delta, 0)]
      );
      if (direction < 0) {
        await client.query(
          `UPDATE lotto_user_exposure
           SET points = points + $5
           WHERE period_id = $1 AND user_id = $2 AND bet_type = $3 AND number_key = $4`,
          [periodId, userId, line.betType, stake.numberKey, delta]
        );
      }
      await client.query(
        `INSERT INTO lotto_global_exposure (period_id, station, bet_type, number_key, points)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (period_id, station, bet_type, number_key)
         DO UPDATE SET points = lotto_global_exposure.points + EXCLUDED.points`,
        [periodId, station, line.betType, stake.numberKey, Math.max(delta, 0)]
      );
      if (direction < 0) {
        await client.query(
          `UPDATE lotto_global_exposure
           SET points = points + $5
           WHERE period_id = $1 AND station = $2 AND bet_type = $3 AND number_key = $4`,
          [periodId, station, line.betType, stake.numberKey, delta]
        );
      }
    }
  }
  for (const [betType, delta] of periodAdds) {
    await client.query(
      `INSERT INTO lotto_user_period_points (period_id, user_id, bet_type, points)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (period_id, user_id, bet_type)
       DO UPDATE SET points = lotto_user_period_points.points + EXCLUDED.points`,
      [periodId, userId, betType, Math.max(delta, 0)]
    );
    if (direction < 0) {
      await client.query(
        `UPDATE lotto_user_period_points
         SET points = points + $4
         WHERE period_id = $1 AND user_id = $2 AND bet_type = $3`,
        [periodId, userId, betType, delta]
      );
    }
  }
}

async function assertCaps(
  client: DbClient,
  periodId: string,
  userId: string,
  station: string,
  lines: ParsedLine[]
): Promise<void> {
  const periodAdds = new Map<LottoBetType, number>();
  const numberAdds = new Map<string, number>();
  const globalAdds = new Map<string, number>();

  for (const line of lines) {
    for (const stake of line.stakes) {
      const numberId = `${line.betType}:${stake.numberKey}`;
      numberAdds.set(numberId, (numberAdds.get(numberId) ?? 0) + stake.points);
      globalAdds.set(numberId, (globalAdds.get(numberId) ?? 0) + stake.points);
      periodAdds.set(line.betType, (periodAdds.get(line.betType) ?? 0) + stake.points);
    }
  }

  for (const [betType, add] of periodAdds) {
    const current = await readUserPeriodPoints(client, periodId, userId, betType);
    if (current + add > USER_PERIOD_CAP[betType]) {
      throw new LottoTicketError(
        "USER_PERIOD_CAP",
        `User period cap exceeded for ${betType}`,
        409
      );
    }
  }

  for (const line of lines) {
    for (const stake of line.stakes) {
      const numberId = `${line.betType}:${stake.numberKey}`;
      const userAdd = numberAdds.get(numberId) ?? 0;
      const userCurrent = await readUserNumberPoints(
        client,
        periodId,
        userId,
        line.betType,
        stake.numberKey
      );
      if (userCurrent + userAdd > USER_NUMBER_CAP[line.betType]) {
        throw new LottoTicketError(
          "USER_NUMBER_CAP",
          `User number cap exceeded for ${line.betType} ${stake.numberKey}`,
          409
        );
      }
      const globalAdd = globalAdds.get(numberId) ?? 0;
      const globalCurrent = await readGlobalPoints(
        client,
        periodId,
        station,
        line.betType,
        stake.numberKey
      );
      if (globalCurrent + globalAdd > GLOBAL_NUMBER_CAP[line.betType]) {
        throw new LottoTicketError(
          "GLOBAL_NUMBER_CAP",
          `Number cap exceeded for ${line.betType} ${stake.numberKey}`,
          409
        );
      }
      numberAdds.set(numberId, 0);
      globalAdds.set(numberId, 0);
    }
  }
}

function linesFromStored(ticket: StoredTicket): ParsedLine[] {
  return ticket.lines.map((line) => {
    const betType = line.betType as LottoBetType;
    const combo = betType.startsWith("XIEN_") || betType === "LO_TRUOT_4";
    return {
      betType,
      numbers: line.numbers,
      points: line.points,
      unitPrice: BigInt(line.unitPrice),
      stakeAmount: BigInt(line.stakeAmount),
      stakes: combo
        ? [{ numberKey: [...line.numbers].sort().join("-"), points: line.points }]
        : line.numbers.map((number) => ({ numberKey: number, points: line.points }))
    };
  });
}

async function walletOf(pool: DbPool, userId: string) {
  const wallet = await getWallet(pool, userId);
  return { available: wallet.available, locked: wallet.locked };
}

async function rejectPendingTicket(
  pool: DbPool,
  ticket: StoredTicket,
  lines: ParsedLine[]
): Promise<void> {
  await withTransaction(pool, async (client) => {
    const locked = await loadTicketForUpdate(client, ticket.id);
    if (!locked || locked.status !== "pending") return;
    await addExposure(client, locked.periodId, locked.userId, locked.station, lines, -1);
    await client.query(
      `UPDATE lotto_tickets SET status = 'rejected' WHERE id = $1`,
      [locked.id]
    );
  });
}

export async function placeTicket(
  pool: DbPool,
  input: PlaceTicketInput,
  now: Date = new Date()
): Promise<TicketResult> {
  const idempotencyKey = requireIdempotencyKey(input.idempotencyKey);
  await ensureLottoPeriods(pool, now);

  const existing = await findTicketByIdempotency(pool, input.userId, idempotencyKey);
  if (existing) {
    if (existing.status === "accepted" || existing.status === "cancelled") {
      return { ...existing, wallet: await walletOf(pool, input.userId), replayed: true };
    }
    if (existing.status === "pending") {
      return finishPendingLock(pool, existing, now);
    }
    throw new LottoTicketError("TICKET_REJECTED", "Previous ticket with this key was rejected", 409);
  }

  const reserved = await withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `lotto:place:${input.userId}:${idempotencyKey}`
    ]);
    const replay = await client.query(
      `SELECT id FROM lotto_tickets WHERE user_id = $1 AND idempotency_key = $2`,
      [input.userId, idempotencyKey]
    );
    if (replay.rowCount === 1) {
      return { replayId: String(replay.rows[0].id) };
    }

    const period = await loadPeriodForUpdate(client, input.periodId);
    if (!period) {
      throw new LottoTicketError("PERIOD_NOT_FOUND", "Period not found", 404);
    }
    if (!periodOpen(period.status, period.cutoffAt, now)) {
      if (period.status === "OPEN") await markPeriodCutoff(client, period.id);
      throw new LottoTicketError("CUTOFF", "Period is closed for new tickets", 409);
    }

    const parsed = parseTicketLines(period.product, input.lines);
    const station = resolveStation(period.product, input.station);
    await assertCaps(client, period.id, input.userId, station, parsed.lines);

    const ticketSeq = await nextTicketSeq(client, period.id, input.userId);
    const inserted = await client.query(
      `INSERT INTO lotto_tickets (
         period_id, user_id, status, station, ticket_seq, stake_amount, idempotency_key, created_at
       ) VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        period.id,
        input.userId,
        station,
        ticketSeq,
        parsed.stakeAmount.toString(),
        idempotencyKey,
        now.toISOString()
      ]
    );
    const ticketId = String(inserted.rows[0].id);
    for (const [index, line] of parsed.lines.entries()) {
      await client.query(
        `INSERT INTO lotto_ticket_lines (
           ticket_id, line_no, bet_type, numbers, points, unit_price, stake_amount
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          ticketId,
          index + 1,
          line.betType,
          line.numbers,
          line.points,
          line.unitPrice.toString(),
          line.stakeAmount.toString()
        ]
      );
    }
    await addExposure(client, period.id, input.userId, station, parsed.lines, 1);
    return { ticketId, parsed, period, station, ticketSeq };
  });

  if ("replayId" in reserved && reserved.replayId) {
    const ticket = await loadTicket(pool, reserved.replayId);
    if (!ticket) throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 404);
    if (ticket.status === "pending") return finishPendingLock(pool, ticket, now);
    return { ...ticket, wallet: await walletOf(pool, input.userId), replayed: true };
  }

  const ticket = await loadTicket(pool, reserved.ticketId!);
  if (!ticket) throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 500);
  return finishPendingLock(pool, ticket, now);
}

async function finishPendingLock(pool: DbPool, ticket: StoredTicket, now: Date): Promise<TicketResult> {
  const lines = linesFromStored(ticket);
  let lockedJournal: { journalId: string; journalCreatedAt: string; replayed: boolean; wallet: { available: string; locked: string } } | undefined;
  try {
    const locked = await lockFunds(pool, {
      idempotencyKey: `lotto:lock:${ticket.periodId}:${ticket.userId}:${ticket.ticketSeq}`,
      userId: ticket.userId,
      amount: ticket.stakeAmount,
      businessRef: `lotto-ticket:${ticket.id}`,
      actor: "game-workers"
    });
    lockedJournal = locked;

    const accepted = await withTransaction(pool, async (client) => {
      const period = await loadPeriodForUpdate(client, ticket.periodId);
      const current = await loadTicketForUpdate(client, ticket.id);
      if (!current) throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 404);
      if (current.status === "accepted") return current;
      if (!period || !periodOpen(period.status, period.cutoffAt, now)) {
        if (period?.status === "OPEN") await markPeriodCutoff(client, period.id);
        throw new LottoTicketError("CUTOFF", "Period is closed for new tickets", 409);
      }
      await client.query(
        `UPDATE lotto_tickets
         SET status = 'accepted',
             lock_journal_id = $2,
             lock_journal_created_at = $3::timestamptz
         WHERE id = $1`,
        [current.id, locked.journalId, locked.journalCreatedAt]
      );
      const updated = await loadTicketForUpdate(client, current.id);
      return updated!;
    });

    return {
      ...accepted,
      wallet: { available: locked.wallet.available, locked: locked.wallet.locked },
      replayed: locked.replayed
    };
  } catch (error) {
    if (lockedJournal) {
      await refund(pool, {
        idempotencyKey: `lotto:refund:${ticket.id}`,
        userId: ticket.userId,
        amount: ticket.stakeAmount,
        businessRef: `lotto-ticket:${ticket.id}`,
        actor: "game-workers"
      });
    }
    await rejectPendingTicket(pool, ticket, lines);
    if (error instanceof LottoTicketError) throw error;
    if (error instanceof LedgerError) {
      throw new LottoTicketError(error.code, error.message, error.status);
    }
    throw error;
  }
}

export async function cancelTicket(
  pool: DbPool,
  input: { ticketId: string; userId: string },
  now: Date = new Date()
): Promise<TicketResult> {
  await ensureLottoPeriods(pool, now);

  const prepared = await withTransaction(pool, async (client) => {
    const ticket = await loadTicketForUpdate(client, input.ticketId);
    if (!ticket || ticket.userId !== input.userId) {
      throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 404);
    }
    if (ticket.status === "cancelled") {
      return { ticket, already: true as const };
    }
    if (ticket.status !== "accepted") {
      throw new LottoTicketError("TICKET_NOT_CANCELLABLE", "Only accepted tickets can be cancelled", 409);
    }
    const period = await loadPeriodForUpdate(client, ticket.periodId);
    if (!period) {
      throw new LottoTicketError("PERIOD_NOT_FOUND", "Period not found", 404);
    }
    if (!periodOpen(period.status, period.cutoffAt, now)) {
      if (period.status === "OPEN") await markPeriodCutoff(client, period.id);
      throw new LottoTicketError("CUTOFF", "Cancel rejected after cut-off", 409);
    }
    return { ticket, already: false as const };
  });

  if (prepared.already) {
    return { ...prepared.ticket, wallet: await walletOf(pool, input.userId), replayed: true };
  }

  const refunded = await refund(pool, {
    idempotencyKey: `lotto:refund:${prepared.ticket.id}`,
    userId: input.userId,
    amount: prepared.ticket.stakeAmount,
    businessRef: `lotto-ticket:${prepared.ticket.id}`,
    actor: "game-workers"
  });

  const cancelled = await withTransaction(pool, async (client) => {
    const ticket = await loadTicketForUpdate(client, input.ticketId);
    if (!ticket) throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 404);
    if (ticket.status === "cancelled") return ticket;
    await addExposure(
      client,
      ticket.periodId,
      ticket.userId,
      ticket.station,
      linesFromStored(ticket),
      -1
    );
    await client.query(
      `UPDATE lotto_tickets
       SET status = 'cancelled',
           cancelled_at = $2,
           refund_journal_id = $3,
           refund_journal_created_at = $4::timestamptz
       WHERE id = $1`,
      [ticket.id, now.toISOString(), refunded.journalId, refunded.journalCreatedAt]
    );
    return (await loadTicketForUpdate(client, ticket.id))!;
  });

  return {
    ...cancelled,
    wallet: { available: refunded.wallet.available, locked: refunded.wallet.locked },
    replayed: refunded.replayed
  };
}

export async function getTicket(
  pool: DbPool,
  ticketId: string,
  userId: string
): Promise<TicketResult> {
  const ticket = await loadTicket(pool, ticketId);
  if (!ticket || ticket.userId !== userId) {
    throw new LottoTicketError("TICKET_NOT_FOUND", "Ticket not found", 404);
  }
  return { ...ticket, wallet: await walletOf(pool, userId), replayed: false };
}
