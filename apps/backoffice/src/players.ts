import { isIP } from "node:net";
import pg from "pg";
import { adminAdjust, LedgerError, type AdjustDirection } from "@casino/ledger";
import { withAuditAsync, type AuditSink } from "./audit.js";
import { assertPermission, type AdminPrincipal } from "./rbac.js";

export type PlayerRecord = {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  displayName: string;
  status: string;
  createdAt: string;
  wallet: { available: string; locked: string } | null;
  lastIps: string[];
};

export type GameHistoryRound = {
  handId: string;
  historyId: string;
  gameCode: string;
  tableId: string | null;
  roundNo: string | null;
  status: string;
  startedAt: string;
  settledAt: string | null;
  stakeAmount: string;
  payoutAmount: string;
  betPayload: unknown;
  result: unknown;
  fairness: unknown;
  ledgerJournalId: string | null;
  createdAt: string;
};

export type GameHistoryResult = {
  playerId: string;
  rounds: GameHistoryRound[];
  note: string | null;
};

export type CoinAdjustInput = {
  direction: string;
  amount: unknown;
  idempotencyKey: string;
  reason: string;
  currency?: string;
};

export type PlayerSearchQuery = {
  id?: string;
  username?: string;
  ip?: string;
  status?: string;
  createdFrom?: string;
  createdTo?: string;
  minAvailable?: string;
  maxAvailable?: string;
};

export type LedgerEntryView = {
  id: string;
  accountId: string;
  accountType: string;
  ownerUserId: string | null;
  side: string;
  amount: string;
};

export type LedgerJournalView = {
  journalId: string;
  createdAt: string;
  operation: string;
  businessRef: string;
  actor: string;
  entries: LedgerEntryView[];
};

export type PlayerLedgerResult = {
  playerId: string;
  currency: "xu";
  wallet: { available: string; locked: string } | null;
  journals: LedgerJournalView[];
  note: string | null;
};

const USER_STATUSES = new Set(["active", "locked", "banned"]);

function httpError(message: string, statusCode: number): Error & { statusCode: number } {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
}

function parseOptionalInstant(value: string | undefined, field: string): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    throw httpError(`${field} must be an ISO date or timestamp`, 400);
  }
  return new Date(parsed).toISOString();
}

function parseOptionalXu(value: string | undefined, field: string): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  if (!/^[0-9]+$/.test(trimmed)) {
    throw httpError(`${field} must be a non-negative integer xu amount`, 400);
  }
  return trimmed;
}

function mapLedgerError(error: unknown): never {
  if (error instanceof LedgerError) {
    throw httpError(error.message, error.status);
  }
  throw error;
}

type UserRow = {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  display_name: string;
  status: string;
  created_at: Date;
  available_balance: string | null;
  locked_balance: string | null;
};

export class PgPlayerDirectory {
  readonly #pool: pg.Pool;
  readonly #audit: AuditSink;

  constructor(pool: pg.Pool, audit: AuditSink) {
    this.#pool = pool;
    this.#audit = audit;
  }

  static fromEnv(audit: AuditSink, env: NodeJS.ProcessEnv = process.env): PgPlayerDirectory {
    const connectionString = env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for player admin queries");
    }
    return new PgPlayerDirectory(new pg.Pool({ connectionString }), audit);
  }

  async search(
    actor: AdminPrincipal,
    query: PlayerSearchQuery
  ): Promise<{ players: PlayerRecord[] }> {
    assertPermission(actor, "player.read");
    const id = query.id?.trim() ?? "";
    const username = query.username?.trim() ?? "";
    const ip = query.ip?.trim() ?? "";
    if (!id && !username && !ip) {
      throw httpError("search requires id, username, or ip", 400);
    }
    if (ip && isIP(ip) === 0) {
      throw httpError("ip must be a valid IPv4 or IPv6 address", 400);
    }

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (id) {
      params.push(id);
      clauses.push(`u.id = $${params.length}::uuid`);
    }
    if (username) {
      params.push(username);
      clauses.push(`u.username = $${params.length}`);
    }
    if (ip) {
      params.push(ip);
      clauses.push(`(
        EXISTS (
          SELECT 1 FROM casino.sessions s
           WHERE s.user_id = u.id AND s.ip = $${params.length}::inet
        )
        OR EXISTS (
          SELECT 1 FROM casino.login_history h
           WHERE h.user_id = u.id AND h.ip = $${params.length}::inet
        )
      )`);
    }
    const status = query.status?.trim() ?? "";
    if (status) {
      if (!USER_STATUSES.has(status)) {
        throw httpError("status must be active, locked, or banned", 400);
      }
      params.push(status);
      clauses.push(`u.status = $${params.length}::casino.user_status`);
    }
    const createdFrom = parseOptionalInstant(query.createdFrom, "createdFrom");
    if (createdFrom) {
      params.push(createdFrom);
      clauses.push(`u.created_at >= $${params.length}::timestamptz`);
    }
    const createdTo = parseOptionalInstant(query.createdTo, "createdTo");
    if (createdTo) {
      params.push(createdTo);
      clauses.push(`u.created_at <= $${params.length}::timestamptz`);
    }
    const minAvailable = parseOptionalXu(query.minAvailable, "minAvailable");
    if (minAvailable !== null) {
      params.push(minAvailable);
      clauses.push(`COALESCE(w.available_balance, 0) >= $${params.length}::bigint`);
    }
    const maxAvailable = parseOptionalXu(query.maxAvailable, "maxAvailable");
    if (maxAvailable !== null) {
      params.push(maxAvailable);
      clauses.push(`COALESCE(w.available_balance, 0) <= $${params.length}::bigint`);
    }

    try {
      const result = await this.#pool.query<UserRow>(
        `SELECT u.id, u.username, u.email, u.phone, u.display_name, u.status, u.created_at,
                w.available_balance::text, w.locked_balance::text
           FROM casino.users u
           LEFT JOIN casino.wallets w ON w.user_id = u.id
          WHERE ${clauses.join(" AND ")}
          ORDER BY u.created_at ASC, u.id ASC
          LIMIT 50`,
        params
      );
      const players = [];
      for (const row of result.rows) {
        players.push(await this.#toRecord(row));
      }
      return { players };
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "22P02") {
        throw httpError("id must be a UUID", 400);
      }
      throw error;
    }
  }

  async get(actor: AdminPrincipal, playerId: string): Promise<PlayerRecord> {
    assertPermission(actor, "player.read");
    const row = await this.#loadUser(playerId);
    return this.#toRecord(row);
  }

  async history(actor: AdminPrincipal, playerId: string): Promise<GameHistoryResult> {
    assertPermission(actor, "player.read");
    await this.#loadUser(playerId);
    const result = await this.#pool.query<{
      history_id: string;
      hand_id: string;
      game_code: string;
      table_id: string | null;
      round_no: string | null;
      status: string;
      started_at: Date;
      settled_at: Date | null;
      stake_amount: string;
      payout_amount: string;
      bet_payload: unknown;
      result: unknown;
      fairness: unknown;
      ledger_journal_id: string | null;
      created_at: Date;
    }>(
      `SELECT h.id AS history_id, h.hand_id, h.game_code, g.table_id, g.round_no::text,
              g.status, g.started_at, g.settled_at, h.stake_amount::text, h.payout_amount::text,
              h.bet_payload, g.result, g.fairness, h.ledger_journal_id, h.created_at
         FROM casino.hand_history h
         JOIN casino.game_hands g
           ON g.id = h.hand_id AND g.created_at = h.hand_created_at
        WHERE h.user_id = $1
        ORDER BY h.created_at DESC, h.id DESC
        LIMIT 100`,
      [playerId]
    );
    const rounds = result.rows.map((row) => ({
      handId: row.hand_id,
      historyId: row.history_id,
      gameCode: row.game_code,
      tableId: row.table_id,
      roundNo: row.round_no,
      status: row.status,
      startedAt: row.started_at.toISOString(),
      settledAt: row.settled_at ? row.settled_at.toISOString() : null,
      stakeAmount: row.stake_amount,
      payoutAmount: row.payout_amount,
      betPayload: row.bet_payload,
      result: row.result,
      fairness: row.fairness,
      ledgerJournalId: row.ledger_journal_id,
      createdAt: row.created_at.toISOString()
    }));
    return {
      playerId,
      rounds,
      note:
        rounds.length === 0
          ? "No game rounds are recorded for this player. game_hands and hand_history exist; engines have not written rounds on this branch."
          : null
    };
  }

  async ledger(actor: AdminPrincipal, playerId: string): Promise<PlayerLedgerResult> {
    assertPermission(actor, "player.read");
    const player = await this.#toRecord(await this.#loadUser(playerId));
    const journals = await this.#pool.query<{
      id: string;
      created_at: Date;
      operation: string;
      business_ref: string;
      actor: string;
    }>(
      `SELECT DISTINCT j.id, j.created_at, j.operation::text, j.business_ref, j.actor
         FROM casino.ledger_journals j
         JOIN casino.ledger_entries e
           ON e.journal_id = j.id AND e.created_at = j.created_at
         JOIN casino.ledger_accounts a
           ON a.id = e.account_id
        WHERE a.owner_user_id = $1
        ORDER BY j.created_at DESC, j.id DESC
        LIMIT 100`,
      [playerId]
    );

    const views: LedgerJournalView[] = [];
    for (const journal of journals.rows) {
      const entries = await this.#pool.query<{
        id: string;
        account_id: string;
        account_type: string;
        owner_user_id: string | null;
        side: string;
        amount: string;
      }>(
        `SELECT e.id, e.account_id, a.account_type::text, a.owner_user_id, e.side::text, e.amount::text
           FROM casino.ledger_entries e
           JOIN casino.ledger_accounts a ON a.id = e.account_id
          WHERE e.journal_id = $1
          ORDER BY e.side ASC, a.account_type ASC, e.id ASC`,
        [journal.id]
      );
      views.push({
        journalId: journal.id,
        createdAt: journal.created_at.toISOString(),
        operation: journal.operation,
        businessRef: journal.business_ref,
        actor: journal.actor,
        entries: entries.rows.map((row) => ({
          id: row.id,
          accountId: row.account_id,
          accountType: row.account_type,
          ownerUserId: row.owner_user_id,
          side: row.side,
          amount: row.amount
        }))
      });
    }

    return {
      playerId,
      currency: "xu",
      wallet: player.wallet,
      journals: views,
      note:
        views.length === 0
          ? "No ledger journals are recorded for this player. Wallet balances are shown from the real ledger tables."
          : null
    };
  }

  async lock(actor: AdminPrincipal, playerId: string, reason: string): Promise<PlayerRecord> {
    assertPermission(actor, "player.lock");
    const trimmed = reason.trim();
    if (!trimmed) {
      throw httpError("lock reason is required", 400);
    }
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "player.lock",
        resourceType: "player",
        resourceId: playerId
      },
      async () => this.#lockSnapshot(playerId),
      async () => {
        const current = await this.#loadUser(playerId);
        if (current.status === "banned") {
          throw httpError("banned accounts cannot be locked through this API", 409);
        }
        await this.#pool.query(
          `UPDATE casino.users
              SET status = 'locked', updated_at = now()
            WHERE id = $1`,
          [playerId]
        );
        await this.#pool.query(
          `UPDATE casino.sessions
              SET revoked_at = now()
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [playerId]
        );
        return this.get(actor, playerId);
      },
      (result) => ({ ...result, reason: trimmed }),
      async (beforeValue) => {
        await this.#restoreLockSnapshot(beforeValue);
      }
    );
  }

  async unlock(actor: AdminPrincipal, playerId: string, reason: string): Promise<PlayerRecord> {
    assertPermission(actor, "player.lock");
    const trimmed = reason.trim();
    if (!trimmed) {
      throw httpError("unlock reason is required", 400);
    }
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "player.unlock",
        resourceType: "player",
        resourceId: playerId
      },
      async () => this.#lockSnapshot(playerId),
      async () => {
        const current = await this.#loadUser(playerId);
        if (current.status === "banned") {
          throw httpError("banned accounts cannot be unlocked through this API", 409);
        }
        if (current.status !== "locked") {
          throw httpError("account is not locked", 409);
        }
        await this.#pool.query(
          `UPDATE casino.users
              SET status = 'active', updated_at = now()
            WHERE id = $1`,
          [playerId]
        );
        return this.get(actor, playerId);
      },
      (result) => ({ ...result, reason: trimmed }),
      async (beforeValue) => {
        await this.#restoreLockSnapshot(beforeValue);
      }
    );
  }

  async adjustCoins(
    actor: AdminPrincipal,
    playerId: string,
    input: CoinAdjustInput
  ): Promise<{
    player: PlayerRecord;
    journalId: string;
    replayed: boolean;
    direction: AdjustDirection;
    amount: string;
  }> {
    assertPermission(actor, "player.coins.adjust");
    if (input.currency && input.currency !== "xu") {
      throw httpError("only virtual xu adjustments are allowed", 400);
    }
    if (input.direction !== "credit" && input.direction !== "debit") {
      throw httpError("direction must be credit or debit", 400);
    }
    const reason = input.reason.trim();
    if (!reason) {
      throw httpError("adjust reason is required", 400);
    }
    await this.#loadUser(playerId);

    const businessRef = `admin-adjust:${playerId}:${reason}`.slice(0, 128);
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "player.coins.adjust",
        resourceType: "player_wallet",
        resourceId: playerId
      },
      async () => this.#walletSnapshot(playerId),
      async () => {
        try {
          const posted = await adminAdjust(this.#pool, {
            idempotencyKey: input.idempotencyKey,
            userId: playerId,
            direction: input.direction as AdjustDirection,
            amount: input.amount,
            businessRef,
            actor: actor.userId
          });
          return {
            player: await this.get({ ...actor, role: actor.role }, playerId),
            journalId: posted.journalId,
            replayed: posted.replayed,
            direction: posted.direction,
            amount: posted.amount
          };
        } catch (error) {
          mapLedgerError(error);
        }
      },
      (result) => ({
        available: result.player.wallet?.available ?? null,
        locked: result.player.wallet?.locked ?? null,
        journalId: result.journalId,
        replayed: result.replayed,
        direction: result.direction,
        amount: result.amount,
        reason,
        idempotencyKey: input.idempotencyKey,
        unit: "xu"
      }),
      async () => {
        // Ledger journals are append-only. A failed audit after a posted
        // ADMIN_ADJUST is retried with the same idempotency key.
      }
    );
  }

  async #loadUser(playerId: string): Promise<UserRow> {
    try {
      const result = await this.#pool.query<UserRow>(
        `SELECT u.id, u.username, u.email, u.phone, u.display_name, u.status, u.created_at,
                w.available_balance::text, w.locked_balance::text
           FROM casino.users u
           LEFT JOIN casino.wallets w ON w.user_id = u.id
          WHERE u.id = $1`,
        [playerId]
      );
      const row = result.rows[0];
      if (!row) {
        throw httpError("player not found", 404);
      }
      return row;
    } catch (error) {
      if (error instanceof Error && "statusCode" in error) throw error;
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "22P02") {
        throw httpError("id must be a UUID", 400);
      }
      throw error;
    }
  }

  async #toRecord(row: UserRow): Promise<PlayerRecord> {
    const ips = await this.#pool.query<{ ip: string }>(
      `SELECT DISTINCT ip::text AS ip
         FROM (
           SELECT ip FROM casino.sessions WHERE user_id = $1 AND ip IS NOT NULL
           UNION
           SELECT ip FROM casino.login_history WHERE user_id = $1 AND ip IS NOT NULL
         ) seen
        ORDER BY ip`,
      [row.id]
    );
    return {
      id: row.id,
      username: row.username,
      email: row.email,
      phone: row.phone,
      displayName: row.display_name,
      status: row.status,
      createdAt: row.created_at.toISOString(),
      wallet:
        row.available_balance === null || row.locked_balance === null
          ? null
          : { available: row.available_balance, locked: row.locked_balance },
      lastIps: ips.rows.map((item) => item.ip)
    };
  }

  async #lockSnapshot(playerId: string): Promise<{
    player: PlayerRecord;
    liveSessionIds: string[];
  }> {
    const player = await this.#toRecord(await this.#loadUser(playerId));
    const sessions = await this.#pool.query<{ id: string }>(
      `SELECT id FROM casino.sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [playerId]
    );
    return { player, liveSessionIds: sessions.rows.map((row) => row.id) };
  }

  async #walletSnapshot(playerId: string): Promise<{
    available: string | null;
    locked: string | null;
    status: string;
  }> {
    const row = await this.#loadUser(playerId);
    return {
      available: row.available_balance,
      locked: row.locked_balance,
      status: row.status
    };
  }

  async #restoreLockSnapshot(beforeValue: unknown): Promise<void> {
    if (!beforeValue || typeof beforeValue !== "object" || !("player" in beforeValue)) {
      return;
    }
    const snapshot = beforeValue as { player: PlayerRecord; liveSessionIds: string[] };
    await this.#pool.query(
      `UPDATE casino.users SET status = $2::casino.user_status, updated_at = now() WHERE id = $1`,
      [snapshot.player.id, snapshot.player.status]
    );
    if (snapshot.liveSessionIds.length > 0) {
      await this.#pool.query(
        `UPDATE casino.sessions
            SET revoked_at = NULL
          WHERE id = ANY($1::uuid[])`,
        [snapshot.liveSessionIds]
      );
    }
  }
}
