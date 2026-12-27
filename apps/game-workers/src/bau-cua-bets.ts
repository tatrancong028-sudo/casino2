import { createHash, randomUUID } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { DbPool } from "@casino/shared";
import {
  getWallet,
  lockFunds,
  refund,
  LedgerError,
  type JournalResult,
  type LockCommand,
  type RefundCommand,
  type WalletSnapshot
} from "@casino/ledger";
import {
  BAU_CUA_FACES,
  BauCuaSessionFsm,
  createBauCuaSessionFsm,
  faceName,
  isBauCuaFace,
  type BauCuaFace,
  type BauCuaFaceName,
  type BauCuaOutcome,
  type BauCuaPublicSnapshot,
  type BauCuaRng,
  type BauCuaSessionOptions
} from "./bau-cua.js";
import { redisUrl, tableChannel } from "./session-broadcast.js";
import type { SessionPhase, SessionTransition } from "./session-fsm.js";

/** Spec BCU-T01 defaults. Spot limit is `user_max_per_door`. */
export const DEFAULT_BAU_CUA_BET_LIMITS = {
  minBet: 10,
  stakeStep: 10,
  userMaxPerDoor: 50_000,
  userMaxPerHand: 150_000
} as const;

export type BauCuaBetLimits = {
  minBet: number;
  stakeStep: number;
  userMaxPerDoor: number;
  userMaxPerHand: number;
};

export type BauCuaSpotTotals = [number, number, number, number, number, number];

export type BauCuaBetErrorCode =
  | "INVALID_SPOTS"
  | "INVALID_AMOUNT"
  | "INVALID_FACE"
  | "BELOW_MIN_BET"
  | "INVALID_STAKE_STEP"
  | "SPOT_LIMIT"
  | "HAND_LIMIT"
  | "BETS_CLOSED"
  | "REBET_EMPTY"
  | "REBET_ALREADY_PLACED"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "IDEMPOTENCY_KEY_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "TABLE_NOT_FOUND"
  | "INSUFFICIENT_AVAILABLE"
  | "USER_LOCKED"
  | "LOCK_FAILED";

export class BauCuaBetError extends Error {
  readonly code: BauCuaBetErrorCode;
  readonly status: number;

  constructor(code: BauCuaBetErrorCode, message: string, status = 400) {
    super(message);
    this.name = "BauCuaBetError";
    this.code = code;
    this.status = status;
  }
}

export type ParsedSpotBet = {
  face: BauCuaFace;
  amount: number;
};

export type BauCuaPublicBoard = BauCuaPublicSnapshot & {
  faces: typeof BAU_CUA_FACES;
  spots: BauCuaSpotTotals;
};

export type BauCuaBetResult = {
  tableId: string;
  sessionId: string;
  round: number;
  userId: string;
  replayed: boolean;
  bets: ParsedSpotBet[];
  userSpots: BauCuaSpotTotals;
  spots: BauCuaSpotTotals;
  wallet: { available: string; locked: string };
  board: BauCuaPublicBoard;
};

export type BauCuaLedgerPort = {
  lockFunds: (pool: DbPool, command: LockCommand) => Promise<JournalResult>;
  refund: (pool: DbPool, command: RefundCommand) => Promise<JournalResult>;
  getWallet: (pool: DbPool, userId: string) => Promise<WalletSnapshot>;
};

export const defaultBauCuaLedger: BauCuaLedgerPort = {
  lockFunds,
  refund,
  getWallet
};

export type BauCuaSpotsPayload = {
  type: "bau-cua.spots";
  game: "bau-cua";
  sessionId: string;
  tableId: string;
  round: number;
  phase: SessionPhase;
  acceptsBets: boolean;
  faces: typeof BAU_CUA_FACES;
  spots: BauCuaSpotTotals;
};

export type BauCuaSpotsFanout = {
  target: "room";
  roomId: string;
  payload: BauCuaSpotsPayload;
  publishedAt: number;
  originInstanceId: string;
};

export type BauCuaSpotPublisher = {
  publish: (board: BauCuaPublicBoard) => Promise<number>;
  close: () => Promise<void>;
};

type UserRoundBets = {
  spots: BauCuaSpotTotals;
  betSeq: number;
};

type StoredBet = {
  payloadHash: string;
  result: BauCuaBetResult;
};

function emptySpots(): BauCuaSpotTotals {
  return [0, 0, 0, 0, 0, 0];
}

function copySpots(spots: BauCuaSpotTotals): BauCuaSpotTotals {
  return [spots[0], spots[1], spots[2], spots[3], spots[4], spots[5]];
}

function spotSum(spots: BauCuaSpotTotals): number {
  return spots[0] + spots[1] + spots[2] + spots[3] + spots[4] + spots[5];
}

function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  throw new BauCuaBetError("INVALID_AMOUNT", `${field} must be a positive integer xu amount`);
}

function parseFace(value: unknown): BauCuaFace {
  if (typeof value === "number" && isBauCuaFace(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^[0-5]$/.test(trimmed)) return Number(trimmed) as BauCuaFace;
    const index = BAU_CUA_FACES.indexOf(trimmed.toUpperCase() as BauCuaFaceName);
    if (index >= 0) return index as BauCuaFace;
  }
  throw new BauCuaBetError("INVALID_FACE", "Spot must be a mascot face 0..5 or BAU/CUA/TOM/CA/GA/NAI");
}

function addAmount(target: BauCuaSpotTotals, face: BauCuaFace, amount: number): void {
  target[face] += amount;
}

/** Accept a map of faces or an array of `{ face|spot, amount }` in one request. */
export function parseBauCuaSpots(input: unknown): ParsedSpotBet[] {
  if (input == null) {
    throw new BauCuaBetError("INVALID_SPOTS", "spots is required");
  }

  const totals = emptySpots();
  if (Array.isArray(input)) {
    if (input.length === 0) {
      throw new BauCuaBetError("INVALID_SPOTS", "spots must include at least one mascot");
    }
    for (const [index, row] of input.entries()) {
      if (!row || typeof row !== "object") {
        throw new BauCuaBetError("INVALID_SPOTS", `spots[${index}] must be an object`);
      }
      const item = row as { face?: unknown; spot?: unknown; door?: unknown; amount?: unknown };
      const face = parseFace(item.face ?? item.spot ?? item.door);
      addAmount(totals, face, requirePositiveInt(item.amount, `spots[${index}].amount`));
    }
  } else if (typeof input === "object") {
    const entries = Object.entries(input as Record<string, unknown>);
    if (entries.length === 0) {
      throw new BauCuaBetError("INVALID_SPOTS", "spots must include at least one mascot");
    }
    for (const [key, amount] of entries) {
      addAmount(totals, parseFace(key), requirePositiveInt(amount, `spots.${key}`));
    }
  } else {
    throw new BauCuaBetError("INVALID_SPOTS", "spots must be an array or a face map");
  }

  const bets: ParsedSpotBet[] = [];
  for (let face = 0; face < 6; face += 1) {
    if (totals[face] > 0) bets.push({ face: face as BauCuaFace, amount: totals[face] });
  }
  if (bets.length === 0) {
    throw new BauCuaBetError("INVALID_SPOTS", "spots must include at least one mascot");
  }
  return bets;
}

function requireIdempotencyKey(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new BauCuaBetError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency key is required");
  }
  const key = value.trim();
  if (key.length > 128) {
    throw new BauCuaBetError("IDEMPOTENCY_KEY_INVALID", "Idempotency key is too long");
  }
  return key;
}

function ledgerKey(kind: string, key: string): string {
  const value = `${kind}:${key}`;
  if (value.length <= 128) return value;
  return `${kind}:${createHash("sha256").update(key).digest("hex")}`;
}

function payloadHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function mapLedgerError(error: unknown): never {
  if (error instanceof LedgerError) {
    if (error.code === "INSUFFICIENT_AVAILABLE") {
      throw new BauCuaBetError("INSUFFICIENT_AVAILABLE", error.message, error.status);
    }
    if (error.code === "USER_LOCKED") {
      throw new BauCuaBetError("USER_LOCKED", error.message, error.status);
    }
    throw new BauCuaBetError("LOCK_FAILED", error.message, error.status);
  }
  throw error;
}

export function spotsPayload(board: BauCuaPublicBoard): BauCuaSpotsPayload {
  return {
    type: "bau-cua.spots",
    game: "bau-cua",
    sessionId: board.sessionId,
    tableId: board.tableId,
    round: board.round,
    phase: board.phase,
    acceptsBets: board.acceptsBets,
    faces: BAU_CUA_FACES,
    spots: copySpots(board.spots)
  };
}

export function spotsFanout(
  board: BauCuaPublicBoard,
  instanceId: string,
  publishedAt = Date.now()
): BauCuaSpotsFanout {
  return {
    target: "room",
    roomId: board.tableId,
    payload: spotsPayload(board),
    publishedAt,
    originInstanceId: instanceId
  };
}

export async function createBauCuaSpotPublisher(options: {
  url?: string;
  instanceId?: string;
} = {}): Promise<BauCuaSpotPublisher> {
  const publisher = createClient({ url: options.url ?? redisUrl() }) as RedisClientType;
  publisher.on("error", (error) => {
    console.error("bau-cua spots redis publisher error", error);
  });
  await publisher.connect();
  const instanceId = options.instanceId ?? randomUUID();

  return {
    publish: async (board) => {
      const message = spotsFanout(board, instanceId);
      return publisher.publish(tableChannel(board.tableId), JSON.stringify(message));
    },
    close: async () => {
      if (!publisher.isOpen) return;
      try {
        await publisher.quit();
      } catch {
        publisher.disconnect();
      }
    }
  };
}

export type BauCuaUserRoundRecord = {
  spots: BauCuaSpotTotals;
  betSeq: number;
};

export type BauCuaStoredBetRecord = {
  payloadHash: string;
  result: BauCuaBetResult;
};

/** Redis/process persistence. Includes hidden dice. Never send this to clients. */
export type BauCuaTableRecord = {
  tableId: string;
  sessionId: string;
  phase: SessionPhase;
  round: number;
  multiplierEnabled: boolean;
  outcome: BauCuaOutcome;
  spots: BauCuaSpotTotals;
  current: Record<string, BauCuaUserRoundRecord>;
  previous: Record<string, BauCuaSpotTotals>;
  idempotency: Record<string, BauCuaStoredBetRecord>;
};

export type BauCuaTableOptions = BauCuaSessionOptions & {
  pool: DbPool;
  limits?: Partial<BauCuaBetLimits>;
  ledger?: BauCuaLedgerPort;
  publisher?: BauCuaSpotPublisher;
  restore?: BauCuaTableRecord;
};

/**
 * One Bầu Cua table: BCU-T03 FSM plus the current round's six mascot spots.
 * Clients receive `publicBoard()` only. The FSM instance is never published.
 */
export class BauCuaBettingTable {
  readonly tableId: string;
  readonly limits: BauCuaBetLimits;
  readonly #fsm: BauCuaSessionFsm;
  readonly #pool: DbPool;
  readonly #ledger: BauCuaLedgerPort;
  readonly #publisher?: BauCuaSpotPublisher;
  #spots: BauCuaSpotTotals = emptySpots();
  #current = new Map<string, UserRoundBets>();
  #previous = new Map<string, BauCuaSpotTotals>();
  #idempotency = new Map<string, StoredBet>();
  #queue: Promise<void> = Promise.resolve();

  constructor(options: BauCuaTableOptions) {
    const restore = options.restore;
    this.#fsm = createBauCuaSessionFsm(
      restore
        ? {
            tableId: restore.tableId,
            sessionId: restore.sessionId,
            multiplierEnabled: restore.multiplierEnabled,
            phase: restore.phase,
            round: restore.round,
            outcome: restore.outcome,
            rng: options.rng
          }
        : options
    );
    this.tableId = this.#fsm.tableId;
    this.limits = { ...DEFAULT_BAU_CUA_BET_LIMITS, ...options.limits };
    this.#pool = options.pool;
    this.#ledger = options.ledger ?? defaultBauCuaLedger;
    this.#publisher = options.publisher;
    if (restore) {
      this.#spots = copySpots(restore.spots);
      this.#current = new Map(
        Object.entries(restore.current).map(([userId, bets]) => [
          userId,
          { spots: copySpots(bets.spots), betSeq: bets.betSeq }
        ])
      );
      this.#previous = new Map(
        Object.entries(restore.previous).map(([userId, spots]) => [userId, copySpots(spots)])
      );
      this.#idempotency = new Map(Object.entries(restore.idempotency));
    }
  }

  /** Store-only table record. Includes hidden dice until reveal. */
  exportRecord(): BauCuaTableRecord {
    const persisted = this.#fsm.persistState();
    return {
      tableId: persisted.tableId,
      sessionId: persisted.sessionId,
      phase: persisted.phase,
      round: persisted.round,
      multiplierEnabled: persisted.multiplierEnabled,
      outcome: persisted.outcome,
      spots: copySpots(this.#spots),
      current: Object.fromEntries(
        [...this.#current.entries()].map(([userId, bets]) => [
          userId,
          { spots: copySpots(bets.spots), betSeq: bets.betSeq }
        ])
      ),
      previous: Object.fromEntries(
        [...this.#previous.entries()].map(([userId, spots]) => [userId, copySpots(spots)])
      ),
      idempotency: Object.fromEntries(this.#idempotency.entries())
    };
  }

  getPhase(): SessionPhase {
    return this.#fsm.getPhase();
  }

  getRound(): number {
    return this.#fsm.getRound();
  }

  canAcceptBets(): boolean {
    return this.#fsm.canAcceptBets();
  }

  /** Public board for HTTP, WS, and Redis. Omits dice and M until reveal. */
  publicBoard(): BauCuaPublicBoard {
    return {
      ...this.#fsm.publicSnapshot(),
      faces: BAU_CUA_FACES,
      spots: copySpots(this.#spots)
    };
  }

  toJSON(): BauCuaPublicBoard {
    return this.publicBoard();
  }

  userSpots(userId: string): BauCuaSpotTotals {
    return copySpots(this.#current.get(userId)?.spots ?? emptySpots());
  }

  previousSpots(userId: string): BauCuaSpotTotals {
    return copySpots(this.#previous.get(userId) ?? emptySpots());
  }

  lock(): SessionTransition {
    this.#previous = new Map(
      [...this.#current.entries()].map(([userId, bets]) => [userId, copySpots(bets.spots)])
    );
    return this.#fsm.lock();
  }

  reveal(): SessionTransition {
    return this.#fsm.reveal();
  }

  payout(): SessionTransition {
    return this.#fsm.payout();
  }

  nextRound(): SessionTransition {
    const transition = this.#fsm.nextRound();
    this.#current.clear();
    this.#spots = emptySpots();
    this.#idempotency.clear();
    return transition;
  }

  async placeBets(input: {
    userId: string;
    spots: unknown;
    idempotencyKey: unknown;
  }): Promise<BauCuaBetResult> {
    return this.#exclusive(() => this.#placeLocked(input.userId, parseBauCuaSpots(input.spots), input.idempotencyKey, "bet"));
  }

  async rebet(input: { userId: string; idempotencyKey: unknown }): Promise<BauCuaBetResult> {
    return this.#exclusive(async () => {
      if (!this.#fsm.canAcceptBets()) {
        throw new BauCuaBetError("BETS_CLOSED", "Bets are accepted only during BETTING", 409);
      }
      const previous = this.#previous.get(input.userId);
      if (!previous || spotSum(previous) === 0) {
        throw new BauCuaBetError("REBET_EMPTY", "No previous-round bets to repeat", 409);
      }
      const current = this.#current.get(input.userId);
      if (current && spotSum(current.spots) > 0) {
        throw new BauCuaBetError("REBET_ALREADY_PLACED", "Rebet is available before this round has bets", 409);
      }
      const bets: ParsedSpotBet[] = [];
      for (let face = 0; face < 6; face += 1) {
        if (previous[face] > 0) bets.push({ face: face as BauCuaFace, amount: previous[face] });
      }
      return this.#placeLocked(input.userId, bets, input.idempotencyKey, "rebet");
    });
  }

  async #placeLocked(
    userId: string,
    bets: ParsedSpotBet[],
    idempotencyKey: unknown,
    kind: "bet" | "rebet"
  ): Promise<BauCuaBetResult> {
    const key = requireIdempotencyKey(idempotencyKey);
    if (!this.#fsm.canAcceptBets()) {
      throw new BauCuaBetError("BETS_CLOSED", "Bets are accepted only during BETTING", 409);
    }

    const hash = payloadHash({ kind, userId, round: this.#fsm.getRound(), bets });
    const replay = this.#idempotency.get(`${userId}:${key}`);
    if (replay) {
      if (replay.payloadHash !== hash) {
        throw new BauCuaBetError("IDEMPOTENCY_CONFLICT", "Idempotency key was reused with a different payload", 409);
      }
      return { ...replay.result, replayed: true, board: this.publicBoard() };
    }

    this.#assertLimits(userId, bets);

    const amount = bets.reduce((sum, bet) => sum + bet.amount, 0);
    const current = this.#current.get(userId) ?? { spots: emptySpots(), betSeq: 0 };
    const betSeq = current.betSeq + 1;
    const businessRef = `bau-cua:${this.#fsm.sessionId}:${this.#fsm.getRound()}:${userId}:${betSeq}`;

    let locked: JournalResult;
    try {
      locked = await this.#ledger.lockFunds(this.#pool, {
        idempotencyKey: ledgerKey("bau-cua:lock", `${this.#fsm.sessionId}:${this.#fsm.getRound()}:${userId}:${key}`),
        userId,
        amount,
        businessRef,
        actor: "game-workers"
      });
    } catch (error) {
      mapLedgerError(error);
    }

    if (!this.#fsm.canAcceptBets()) {
      await this.#ledger.refund(this.#pool, {
        idempotencyKey: ledgerKey("bau-cua:refund-late", `${this.#fsm.sessionId}:${userId}:${key}`),
        userId,
        amount,
        businessRef,
        actor: "game-workers"
      });
      throw new BauCuaBetError("BETS_CLOSED", "Bets are accepted only during BETTING", 409);
    }

    const nextUser = copySpots(current.spots);
    const nextTable = copySpots(this.#spots);
    for (const bet of bets) {
      nextUser[bet.face] += bet.amount;
      nextTable[bet.face] += bet.amount;
    }
    this.#current.set(userId, { spots: nextUser, betSeq });
    this.#spots = nextTable;

    const result: BauCuaBetResult = {
      tableId: this.tableId,
      sessionId: this.#fsm.sessionId,
      round: this.#fsm.getRound(),
      userId,
      replayed: locked.replayed,
      bets,
      userSpots: copySpots(nextUser),
      spots: copySpots(nextTable),
      wallet: { available: locked.wallet.available, locked: locked.wallet.locked },
      board: this.publicBoard()
    };
    this.#idempotency.set(`${userId}:${key}`, { payloadHash: hash, result });

    if (this.#publisher) {
      await this.#publisher.publish(this.publicBoard());
    }
    return result;
  }

  #assertLimits(userId: string, bets: ParsedSpotBet[]): void {
    const current = this.#current.get(userId)?.spots ?? emptySpots();
    let hand = spotSum(current);
    for (const bet of bets) {
      if (bet.amount < this.limits.minBet) {
        throw new BauCuaBetError("BELOW_MIN_BET", `Each spot must be at least ${this.limits.minBet} xu`);
      }
      if (bet.amount % this.limits.stakeStep !== 0) {
        throw new BauCuaBetError(
          "INVALID_STAKE_STEP",
          `Each spot must be a multiple of ${this.limits.stakeStep} xu`
        );
      }
      const nextDoor = current[bet.face] + bet.amount;
      if (nextDoor > this.limits.userMaxPerDoor) {
        throw new BauCuaBetError(
          "SPOT_LIMIT",
          `Spot ${faceName(bet.face)} exceeds the configured limit of ${this.limits.userMaxPerDoor} xu`,
          409
        );
      }
      hand += bet.amount;
    }
    if (hand > this.limits.userMaxPerHand) {
      throw new BauCuaBetError(
        "HAND_LIMIT",
        `Hand total exceeds the configured limit of ${this.limits.userMaxPerHand} xu`,
        409
      );
    }
  }

  async #exclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.#queue;
    this.#queue = previous.then(() => next);
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export type BauCuaRegistryOptions = {
  pool: DbPool;
  limits?: Partial<BauCuaBetLimits>;
  ledger?: BauCuaLedgerPort;
  publisher?: BauCuaSpotPublisher;
  rng?: BauCuaRng;
  multiplierEnabled?: boolean;
};

export class BauCuaTableRegistry {
  readonly #tables = new Map<string, BauCuaBettingTable>();
  readonly #options: BauCuaRegistryOptions;

  constructor(options: BauCuaRegistryOptions) {
    this.#options = options;
  }

  open(tableId: string, extra: Partial<BauCuaTableOptions> = {}): BauCuaBettingTable {
    const existing = this.#tables.get(tableId);
    if (existing) return existing;
    const table = new BauCuaBettingTable({
      tableId,
      pool: extra.pool ?? this.#options.pool,
      limits: extra.limits ?? this.#options.limits,
      ledger: extra.ledger ?? this.#options.ledger,
      publisher: extra.publisher ?? this.#options.publisher,
      rng: extra.rng ?? this.#options.rng,
      multiplierEnabled: extra.multiplierEnabled ?? this.#options.multiplierEnabled,
      sessionId: extra.sessionId
    });
    this.#tables.set(table.tableId, table);
    return table;
  }

  get(tableId: string): BauCuaBettingTable | undefined {
    return this.#tables.get(tableId);
  }

  require(tableId: string): BauCuaBettingTable {
    const table = this.get(tableId);
    if (!table) {
      throw new BauCuaBetError("TABLE_NOT_FOUND", "Bầu Cua table not found", 404);
    }
    return table;
  }
}

let processRegistry: BauCuaTableRegistry | undefined;

export function getBauCuaRegistry(pool: DbPool): BauCuaTableRegistry {
  if (!processRegistry) {
    processRegistry = new BauCuaTableRegistry({ pool });
  }
  return processRegistry;
}

export function setBauCuaRegistry(registry: BauCuaTableRegistry | undefined): void {
  processRegistry = registry;
}
