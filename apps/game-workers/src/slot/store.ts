/**
 * SL-T04 persistence for an open Free Spin / Bonus series.
 * PostgreSQL is the durable copy. Redis is the hot copy. Memory is for tests.
 */
import net from "node:net";
import pg from "pg";
import { BONUS_PRIZE_MULTIPLES } from "./features.js";

export type PendingBonus = {
  prizeMultiples: number[];
  multiplier: number;
  totalBet: number;
  resolved: boolean;
  pickIndex: number | null;
  prizeXu: number | null;
};

export type SlotFeatureState = {
  userId: string;
  handId: string;
  totalBet: number;
  remainingFreeSpins: number;
  playedFreeSpins: number;
  unpaidWin: number;
  multiplier: number;
  freeSpinCap: number;
  pendingBonus: PendingBonus | null;
  updatedAt: string;
};

export interface SlotFeatureStore {
  get(userId: string): Promise<SlotFeatureState | null>;
  put(state: SlotFeatureState): Promise<void>;
  delete(userId: string): Promise<void>;
  close?(): Promise<void>;
}

export function redisFeatureKey(userId: string): string {
  return `slot:feature:${userId}`;
}

export function cloneFeatureState(state: SlotFeatureState): SlotFeatureState {
  return {
    ...state,
    pendingBonus: state.pendingBonus
      ? {
          ...state.pendingBonus,
          prizeMultiples: [...state.pendingBonus.prizeMultiples]
        }
      : null
  };
}

export function seriesStillOpen(state: SlotFeatureState): boolean {
  if (state.remainingFreeSpins > 0) return true;
  return Boolean(state.pendingBonus && !state.pendingBonus.resolved);
}

function assertState(state: SlotFeatureState): void {
  if (!state.userId) throw new Error("slot feature state needs userId");
  if (!state.handId) throw new Error("slot feature state needs handId");
  if (!Number.isInteger(state.totalBet) || state.totalBet <= 0) {
    throw new Error("slot feature totalBet must be a positive integer");
  }
  if (!Number.isInteger(state.remainingFreeSpins) || state.remainingFreeSpins < 0) {
    throw new Error("remainingFreeSpins must be a non-negative integer");
  }
  if (!Number.isInteger(state.playedFreeSpins) || state.playedFreeSpins < 0) {
    throw new Error("playedFreeSpins must be a non-negative integer");
  }
  if (!Number.isInteger(state.unpaidWin) || state.unpaidWin < 0) {
    throw new Error("unpaidWin must be a non-negative integer");
  }
  if (!Number.isInteger(state.multiplier) || state.multiplier < 1) {
    throw new Error("multiplier must be a positive integer");
  }
  if (!Number.isInteger(state.freeSpinCap) || state.freeSpinCap < 1) {
    throw new Error("freeSpinCap must be a positive integer");
  }
}

export class MemorySlotFeatureStore implements SlotFeatureStore {
  readonly #rows = new Map<string, SlotFeatureState>();

  async get(userId: string): Promise<SlotFeatureState | null> {
    const row = this.#rows.get(userId);
    return row ? cloneFeatureState(row) : null;
  }

  async put(state: SlotFeatureState): Promise<void> {
    assertState(state);
    this.#rows.set(state.userId, cloneFeatureState(state));
  }

  async delete(userId: string): Promise<void> {
    this.#rows.delete(userId);
  }
}

type FeatureRow = {
  user_id: string;
  hand_id: string;
  total_bet: string | number;
  remaining_free_spins: number;
  played_free_spins: number;
  unpaid_win: string | number;
  multiplier: number;
  free_spin_cap: number;
  pending_bonus: PendingBonus | null;
  updated_at: Date;
};

function asInt(value: string | number, field: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`slot feature ${field} is not an integer`);
  }
  return parsed;
}

function mapPendingBonus(value: unknown): PendingBonus | null {
  if (value == null) return null;
  if (typeof value !== "object") {
    throw new Error("pending_bonus must be an object");
  }
  const raw = value as Record<string, unknown>;
  const multiples = Array.isArray(raw.prizeMultiples)
    ? raw.prizeMultiples.map((item) => Number(item))
    : [...BONUS_PRIZE_MULTIPLES];
  return {
    prizeMultiples: multiples,
    multiplier: Number(raw.multiplier),
    totalBet: Number(raw.totalBet),
    resolved: Boolean(raw.resolved),
    pickIndex: raw.pickIndex == null ? null : Number(raw.pickIndex),
    prizeXu: raw.prizeXu == null ? null : Number(raw.prizeXu)
  };
}

function mapRow(row: FeatureRow): SlotFeatureState {
  return {
    userId: row.user_id,
    handId: row.hand_id,
    totalBet: asInt(row.total_bet, "total_bet"),
    remainingFreeSpins: row.remaining_free_spins,
    playedFreeSpins: row.played_free_spins,
    unpaidWin: asInt(row.unpaid_win, "unpaid_win"),
    multiplier: row.multiplier,
    freeSpinCap: row.free_spin_cap,
    pendingBonus: mapPendingBonus(row.pending_bonus),
    updatedAt: row.updated_at.toISOString()
  };
}

export class PgSlotFeatureStore implements SlotFeatureStore {
  readonly #pool: pg.Pool;
  readonly #ownsPool: boolean;

  constructor(pool: pg.Pool, ownsPool = false) {
    this.#pool = pool;
    this.#ownsPool = ownsPool;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): PgSlotFeatureStore {
    const connectionString = env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to persist slot free-spin state");
    }
    return new PgSlotFeatureStore(new pg.Pool({ connectionString }), true);
  }

  async get(userId: string): Promise<SlotFeatureState | null> {
    const result = await this.#pool.query<FeatureRow>(
      `SELECT user_id, hand_id, total_bet, remaining_free_spins, played_free_spins,
              unpaid_win, multiplier, free_spin_cap, pending_bonus, updated_at
         FROM casino.slot_feature_state
        WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  }

  async put(state: SlotFeatureState): Promise<void> {
    assertState(state);
    await this.#pool.query(
      `INSERT INTO casino.slot_feature_state (
         user_id, hand_id, total_bet, remaining_free_spins, played_free_spins,
         unpaid_win, multiplier, free_spin_cap, pending_bonus, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now())
       ON CONFLICT (user_id) DO UPDATE SET
         hand_id = EXCLUDED.hand_id,
         total_bet = EXCLUDED.total_bet,
         remaining_free_spins = EXCLUDED.remaining_free_spins,
         played_free_spins = EXCLUDED.played_free_spins,
         unpaid_win = EXCLUDED.unpaid_win,
         multiplier = EXCLUDED.multiplier,
         free_spin_cap = EXCLUDED.free_spin_cap,
         pending_bonus = EXCLUDED.pending_bonus,
         updated_at = now()`,
      [
        state.userId,
        state.handId,
        state.totalBet,
        state.remainingFreeSpins,
        state.playedFreeSpins,
        state.unpaidWin,
        state.multiplier,
        state.freeSpinCap,
        state.pendingBonus ? JSON.stringify(state.pendingBonus) : null
      ]
    );
  }

  async delete(userId: string): Promise<void> {
    await this.#pool.query(`DELETE FROM casino.slot_feature_state WHERE user_id = $1`, [userId]);
  }

  async close(): Promise<void> {
    if (this.#ownsPool) {
      await this.#pool.end();
    }
  }
}

type RedisTarget = {
  host: string;
  port: number;
  password?: string;
};

function parseRedisUrl(redisUrl: string): RedisTarget {
  const parsed = new URL(redisUrl);
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new Error("REDIS_URL must start with redis://");
  }
  return {
    host: parsed.hostname || "127.0.0.1",
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined
  };
}

function encodeCommand(args: readonly string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    out += `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`;
  }
  return out;
}

class RedisConn {
  readonly #target: RedisTarget;
  #socket: net.Socket | undefined;
  #buffer = Buffer.alloc(0);
  #queue: Array<{
    resolve: (value: string | null) => void;
    reject: (error: Error) => void;
  }> = [];

  constructor(target: RedisTarget) {
    this.#target = target;
  }

  async connect(): Promise<void> {
    if (this.#socket && !this.#socket.destroyed) return;
    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host: this.#target.host, port: this.#target.port });
      const onError = (error: Error) => {
        socket.destroy();
        reject(error);
      };
      socket.once("error", onError);
      socket.once("connect", () => {
        socket.off("error", onError);
        this.#socket = socket;
        this.#buffer = Buffer.alloc(0);
        socket.on("data", (chunk) => this.#onData(chunk));
        socket.on("error", (error) => this.#failAll(error));
        socket.on("close", () => this.#failAll(new Error("redis connection closed")));
        resolve();
      });
    });
    if (this.#target.password) {
      await this.command(["AUTH", this.#target.password]);
    }
  }

  async command(args: readonly string[]): Promise<string | null> {
    await this.connect();
    const socket = this.#socket;
    if (!socket) throw new Error("redis socket is not connected");
    return new Promise((resolve, reject) => {
      this.#queue.push({ resolve, reject });
      socket.write(encodeCommand(args));
    });
  }

  async close(): Promise<void> {
    const socket = this.#socket;
    this.#socket = undefined;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      socket.once("close", () => resolve());
      socket.end();
    });
  }

  #failAll(error: Error): void {
    const pending = this.#queue.splice(0);
    for (const item of pending) item.reject(error);
  }

  #onData(chunk: Buffer): void {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    while (this.#queue.length > 0) {
      const parsed = readReply(this.#buffer);
      if (!parsed) return;
      this.#buffer = this.#buffer.subarray(parsed.offset);
      const waiter = this.#queue.shift();
      if (!waiter) return;
      if (parsed.error) waiter.reject(parsed.error);
      else waiter.resolve(parsed.value);
    }
  }
}

function readReply(buffer: Buffer): { value: string | null; offset: number; error?: Error } | null {
  if (buffer.length === 0) return null;
  const type = String.fromCharCode(buffer[0]!);
  const lineEnd = buffer.indexOf("\r\n");
  if (lineEnd < 0) return null;
  const line = buffer.subarray(1, lineEnd).toString("utf8");
  if (type === "+" || type === ":") {
    return { value: line, offset: lineEnd + 2 };
  }
  if (type === "-") {
    return { value: null, offset: lineEnd + 2, error: new Error(line) };
  }
  if (type === "$") {
    const size = Number(line);
    if (size === -1) return { value: null, offset: lineEnd + 2 };
    const start = lineEnd + 2;
    const end = start + size;
    if (buffer.length < end + 2) return null;
    return { value: buffer.subarray(start, end).toString("utf8"), offset: end + 2 };
  }
  return { value: null, offset: lineEnd + 2, error: new Error(`unsupported redis reply ${type}`) };
}

export class RedisSlotFeatureStore implements SlotFeatureStore {
  readonly #conn: RedisConn;

  constructor(redisUrl: string) {
    this.#conn = new RedisConn(parseRedisUrl(redisUrl));
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): RedisSlotFeatureStore {
    const redisUrl = env.REDIS_URL;
    if (!redisUrl) {
      throw new Error("REDIS_URL is required to cache slot free-spin state");
    }
    return new RedisSlotFeatureStore(redisUrl);
  }

  async get(userId: string): Promise<SlotFeatureState | null> {
    const raw = await this.#conn.command(["GET", redisFeatureKey(userId)]);
    if (raw == null) return null;
    return cloneFeatureState(JSON.parse(raw) as SlotFeatureState);
  }

  async put(state: SlotFeatureState): Promise<void> {
    assertState(state);
    await this.#conn.command(["SET", redisFeatureKey(state.userId), JSON.stringify(state)]);
  }

  async delete(userId: string): Promise<void> {
    await this.#conn.command(["DEL", redisFeatureKey(userId)]);
  }

  async close(): Promise<void> {
    await this.#conn.close();
  }
}

/**
 * PostgreSQL is the source of truth so a returning player resumes after Redis loss.
 * Redis keeps the same JSON for the hot path.
 */
export class DurableSlotFeatureStore implements SlotFeatureStore {
  readonly #durable: SlotFeatureStore;
  readonly #cache: SlotFeatureStore | undefined;

  constructor(durable: SlotFeatureStore, cache?: SlotFeatureStore) {
    this.#durable = durable;
    this.#cache = cache;
  }

  async get(userId: string): Promise<SlotFeatureState | null> {
    const durable = await this.#durable.get(userId);
    if (this.#cache) {
      try {
        if (durable) await this.#cache.put(durable);
        else await this.#cache.delete(userId);
      } catch {
        // Resume still works from PostgreSQL when Redis is unavailable.
      }
    }
    return durable;
  }

  async put(state: SlotFeatureState): Promise<void> {
    await this.#durable.put(state);
    if (!this.#cache) return;
    try {
      await this.#cache.put(state);
    } catch {
      // Durable write already succeeded.
    }
  }

  async delete(userId: string): Promise<void> {
    await this.#durable.delete(userId);
    if (!this.#cache) return;
    try {
      await this.#cache.delete(userId);
    } catch {
      // Durable delete already succeeded.
    }
  }

  async close(): Promise<void> {
    await this.#durable.close?.();
    await this.#cache?.close?.();
  }
}

export function createSlotFeatureStore(env: NodeJS.ProcessEnv = process.env): SlotFeatureStore {
  const databaseUrl = env.DATABASE_URL;
  const redisUrl = env.REDIS_URL;
  if (databaseUrl && redisUrl) {
    return new DurableSlotFeatureStore(
      PgSlotFeatureStore.fromEnv(env),
      RedisSlotFeatureStore.fromEnv(env)
    );
  }
  if (databaseUrl) return PgSlotFeatureStore.fromEnv(env);
  if (redisUrl) return RedisSlotFeatureStore.fromEnv(env);
  return new MemorySlotFeatureStore();
}
