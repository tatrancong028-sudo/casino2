import { randomUUID } from "node:crypto";
import { getWallet, lockFunds, refund, LedgerError, type WalletSnapshot } from "@casino/ledger";
import type { DbPool } from "@casino/shared";
import {
  balanceTaiXiuBets,
  isTaiXiuBetSide,
  type TaiXiuBalanceLine,
  type TaiXiuBetSide
} from "./tai-xiu-balance.js";
import {
  createTaiXiuSessionFsm,
  type TaiXiuSessionFsm,
  type TaiXiuSessionOptions,
  type TaiXiuSnapshot
} from "./tai-xiu-fsm.js";

export const TAI_XIU_MIN_BET = 10;
export const TAI_XIU_MAX_BET_PER_USER = 100_000;
export const TAI_XIU_STAKE_STEP = 10;

export type TaiXiuBetErrorCode =
  | "BETTING_CLOSED"
  | "INVALID_SIDE"
  | "INVALID_AMOUNT"
  | "STAKE_STEP"
  | "MIN_BET"
  | "MAX_BET"
  | "OPPOSITE_SIDE"
  | "TABLE_REQUIRED";

export class TaiXiuBetError extends Error {
  readonly code: TaiXiuBetErrorCode;
  readonly status: number;

  constructor(code: TaiXiuBetErrorCode, message: string, status = 400) {
    super(message);
    this.name = "TaiXiuBetError";
    this.code = code;
    this.status = status;
  }
}

export type TaiXiuLiveBet = {
  betSeq: number;
  userId: string;
  side: TaiXiuBetSide;
  stake: number;
  kept: number;
  refunded: number;
  lockJournalId: string;
  refundJournalId?: string;
};

export type TaiXiuPublicBet = {
  betSeq: number;
  userId: string;
  side: TaiXiuBetSide;
  stake: number;
  kept: number;
  refunded: number;
};

export type TaiXiuTableSnapshot = TaiXiuSnapshot & {
  handId: string;
  taiTotal: number;
  xiuTotal: number;
  matched: number;
  balanced: boolean;
  bets: TaiXiuPublicBet[];
};

export type TaiXiuPlaceBetInput = {
  userId: string;
  side: unknown;
  amount: unknown;
  idempotencyKey?: string;
};

export type TaiXiuPlaceBetResult = {
  bet: TaiXiuPublicBet;
  wallet: WalletSnapshot;
  table: TaiXiuTableSnapshot;
  replayed: boolean;
};

export type TaiXiuTablePublisher = (snapshot: TaiXiuTableSnapshot) => Promise<void> | void;

export type TaiXiuTableOptions = TaiXiuSessionOptions & {
  pool: DbPool;
  autoStart?: boolean;
  publish?: TaiXiuTablePublisher;
};

function parseStake(amount: unknown): number {
  if (typeof amount === "number" && Number.isInteger(amount) && amount > 0) return amount;
  if (typeof amount === "string" && /^[1-9][0-9]*$/.test(amount)) return Number(amount);
  throw new TaiXiuBetError("INVALID_AMOUNT", "Bet amount must be a positive integer xu");
}

function publicBet(bet: TaiXiuLiveBet): TaiXiuPublicBet {
  return {
    betSeq: bet.betSeq,
    userId: bet.userId,
    side: bet.side,
    stake: bet.stake,
    kept: bet.kept,
    refunded: bet.refunded
  };
}

function ledgerKey(prefix: string, handId: string, userId: string, tail: string): string {
  const key = `${prefix}:${handId}:${userId}:${tail}`;
  if (key.length <= 128) return key;
  return `${prefix}:${handId}:${tail}`.slice(0, 128);
}

/**
 * One Tài Xỉu table: TX-T03 FSM, immediate ledger locks, last-second bets,
 * and FIFO cân cửa refunds. Clients only receive {@link snapshot}.
 */
export class TaiXiuTable {
  readonly tableId: string;
  private readonly fsm: TaiXiuSessionFsm;
  private readonly pool: DbPool;
  private readonly nowFn: () => number;
  private readonly publish?: TaiXiuTablePublisher;
  private readonly autoStart: boolean;
  private handId = randomUUID();
  private bets: TaiXiuLiveBet[] = [];
  private nextBetSeq = 1;
  private balanced = false;
  private readonly idempotency = new Map<string, TaiXiuPlaceBetResult>();
  private chain: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: TaiXiuTableOptions) {
    this.pool = options.pool;
    this.nowFn = options.now ?? Date.now;
    this.publish = options.publish;
    this.autoStart = options.autoStart ?? false;
    this.fsm = createTaiXiuSessionFsm(options);
    this.tableId = this.fsm.tableId;
    if (this.autoStart) this.start();
  }

  snapshot(now = this.nowFn()): TaiXiuTableSnapshot {
    const session = this.fsm.taiXiuSnapshot(now);
    let taiTotal = 0;
    let xiuTotal = 0;
    for (const bet of this.bets) {
      const amount = this.balanced ? bet.kept : bet.stake;
      if (bet.side === "TAI") taiTotal += amount;
      else xiuTotal += amount;
    }
    return {
      ...session,
      handId: this.handId,
      taiTotal,
      xiuTotal,
      matched: Math.min(taiTotal, xiuTotal),
      balanced: this.balanced,
      bets: this.bets.map(publicBet)
    };
  }

  start(): void {
    if (this.timer) return;
    const arm = () => {
      const wait = Math.max(1, this.fsm.remainingMs());
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.tick().finally(() => {
          if (this.autoStart && this.timer === undefined) arm();
        });
      }, wait);
    };
    arm();
  }

  stop(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  tick(now = this.nowFn()): Promise<TaiXiuTableSnapshot> {
    return this.enqueue(async () => {
      await this.advanceClock(now);
      return this.snapshot(now);
    });
  }

  placeBet(input: TaiXiuPlaceBetInput): Promise<TaiXiuPlaceBetResult> {
    return this.enqueue(() => this.placeBetLocked(input));
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async advanceClock(now: number): Promise<void> {
    const before = this.fsm.getPhase();
    this.fsm.tick(now);
    const phase = this.fsm.getPhase();
    if (before === "BETTING" && phase !== "BETTING") {
      await this.runBalance();
    }
    if (before !== "BETTING" && phase === "BETTING") {
      this.resetRound();
    }
    await this.emit();
  }

  private resetRound(): void {
    this.handId = randomUUID();
    this.bets = [];
    this.nextBetSeq = 1;
    this.balanced = false;
    this.idempotency.clear();
  }

  private userStake(userId: string): number {
    return this.bets.filter((bet) => bet.userId === userId).reduce((sum, bet) => sum + bet.stake, 0);
  }

  private userSide(userId: string): TaiXiuBetSide | undefined {
    return this.bets.find((bet) => bet.userId === userId)?.side;
  }

  private assertBettingOpen(now: number): void {
    this.fsm.tick(now);
    if (!this.fsm.canAcceptBets() || this.fsm.remainingMs(now) <= 0) {
      throw new TaiXiuBetError("BETTING_CLOSED", "Betting is closed for this Tài Xỉu round", 409);
    }
  }

  private async placeBetLocked(input: TaiXiuPlaceBetInput): Promise<TaiXiuPlaceBetResult> {
    const now = this.nowFn();
    await this.advanceClock(now);

    const clientKey = (input.idempotencyKey ?? "").trim() || randomUUID();
    const replayKey = `${input.userId}:${clientKey}`;
    const replayed = this.idempotency.get(replayKey);
    if (replayed) {
      return { ...replayed, table: this.snapshot(now), replayed: true };
    }

    this.assertBettingOpen(this.nowFn());

    if (typeof input.side !== "string" || !isTaiXiuBetSide(input.side)) {
      throw new TaiXiuBetError("INVALID_SIDE", "Side must be TAI or XIU");
    }
    const side = input.side;
    const amount = parseStake(input.amount);
    if (amount < TAI_XIU_MIN_BET) {
      throw new TaiXiuBetError("MIN_BET", `Bet must be at least ${TAI_XIU_MIN_BET} xu`);
    }
    if (amount % TAI_XIU_STAKE_STEP !== 0) {
      throw new TaiXiuBetError("STAKE_STEP", `Bet must be a multiple of ${TAI_XIU_STAKE_STEP} xu`);
    }
    const existingSide = this.userSide(input.userId);
    if (existingSide && existingSide !== side) {
      throw new TaiXiuBetError("OPPOSITE_SIDE", "A player may bet only one side in a round", 409);
    }
    if (this.userStake(input.userId) + amount > TAI_XIU_MAX_BET_PER_USER) {
      throw new TaiXiuBetError(
        "MAX_BET",
        `User stake cannot exceed ${TAI_XIU_MAX_BET_PER_USER} xu in one round`
      );
    }

    const betSeq = this.nextBetSeq;
    const lockKey = ledgerKey("tai-xiu:lock", this.handId, input.userId, String(betSeq));
    const locked = await lockFunds(this.pool, {
      idempotencyKey: lockKey,
      userId: input.userId,
      amount,
      businessRef: `tai-xiu:${this.handId}:${betSeq}`,
      actor: "tai-xiu"
    });

    const afterLock = this.nowFn();
    this.fsm.tick(afterLock);
    if (!this.fsm.canAcceptBets() || this.fsm.remainingMs(afterLock) <= 0) {
      await refund(this.pool, {
        idempotencyKey: ledgerKey("tai-xiu:refund-late", this.handId, input.userId, String(betSeq)),
        userId: input.userId,
        amount,
        businessRef: `tai-xiu-late:${this.handId}:${betSeq}`,
        actor: "tai-xiu"
      });
      if (this.fsm.getPhase() !== "BETTING") await this.runBalance();
      throw new TaiXiuBetError("BETTING_CLOSED", "Betting is closed for this Tài Xỉu round", 409);
    }

    this.nextBetSeq += 1;
    const bet: TaiXiuLiveBet = {
      betSeq,
      userId: input.userId,
      side,
      stake: amount,
      kept: amount,
      refunded: 0,
      lockJournalId: locked.journalId
    };
    this.bets.push(bet);
    const result: TaiXiuPlaceBetResult = {
      bet: publicBet(bet),
      wallet: locked.wallet,
      table: this.snapshot(afterLock),
      replayed: locked.replayed
    };
    this.idempotency.set(replayKey, result);
    await this.emit();
    return result;
  }

  private async runBalance(): Promise<void> {
    if (this.balanced) return;
    const plan = balanceTaiXiuBets(this.bets);
    for (const line of plan.lines) {
      const bet = this.bets.find((item) => item.betSeq === line.betSeq);
      if (!bet) continue;
      bet.kept = line.kept;
      bet.refunded = line.refund;
      if (line.refund > 0) {
        const refunded = await refund(this.pool, {
          idempotencyKey: ledgerKey(
            "tai-xiu:refund-balance",
            this.handId,
            bet.userId,
            String(bet.betSeq)
          ),
          userId: bet.userId,
          amount: line.refund,
          businessRef: `tai-xiu-balance:${this.handId}:${bet.betSeq}`,
          actor: "tai-xiu"
        });
        bet.refundJournalId = refunded.journalId;
      }
    }
    this.balanced = true;
  }

  private async emit(): Promise<void> {
    if (!this.publish) return;
    await this.publish(this.snapshot());
  }
}

export class TaiXiuTableBook {
  private readonly tables = new Map<string, TaiXiuTable>();

  constructor(private readonly defaults: Omit<TaiXiuTableOptions, "tableId">) {}

  getOrCreate(tableId: string, overrides: Partial<TaiXiuTableOptions> = {}): TaiXiuTable {
    const id = tableId.trim();
    if (!id) throw new TaiXiuBetError("TABLE_REQUIRED", "tableId is required");
    const existing = this.tables.get(id);
    if (existing) return existing;
    const created = new TaiXiuTable({
      ...this.defaults,
      ...overrides,
      tableId: id
    });
    this.tables.set(id, created);
    return created;
  }

  get(tableId: string): TaiXiuTable | undefined {
    return this.tables.get(tableId.trim());
  }
}

let sharedBook: TaiXiuTableBook | undefined;

export function getTaiXiuTableBook(pool: DbPool, publish?: TaiXiuTablePublisher): TaiXiuTableBook {
  if (!sharedBook) {
    sharedBook = new TaiXiuTableBook({ pool, autoStart: true, publish });
  }
  return sharedBook;
}

export function resetTaiXiuTableBook(): void {
  sharedBook = undefined;
}

export async function readTaiXiuWallet(pool: DbPool, userId: string): Promise<WalletSnapshot> {
  return getWallet(pool, userId);
}

export { LedgerError };
export type { TaiXiuBalanceLine, TaiXiuBetSide };
