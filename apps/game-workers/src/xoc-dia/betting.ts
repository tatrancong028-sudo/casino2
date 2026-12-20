import { createHash } from "node:crypto";
import { getXocDiaGameConfig, type XocDiaGameConfig } from "@casino/backoffice";
import { getWallet, LedgerError, lockFunds, refund, type WalletSnapshot } from "@casino/ledger";
import type { DbPool } from "@casino/shared";
import { createClient, type RedisClientType } from "redis";
import { redisUrl, tableChannel } from "../session-broadcast.js";
import {
  createXocDiaSessionFsm,
  type XocDiaFsmOptions,
  type XocDiaPhase,
  type XocDiaSessionFsm,
  type XocDiaSnapshot
} from "./fsm.js";

export const XOC_DIA_DOORS = [
  "EVEN",
  "ODD",
  "FOUR_RED",
  "FOUR_WHITE",
  "THREE_RED",
  "THREE_WHITE"
] as const;
export type XocDiaDoor = (typeof XOC_DIA_DOORS)[number];

export const XOC_DIA_ONE_TO_TWELVE_DOORS = ["FOUR_RED", "FOUR_WHITE"] as const;

export type XocDiaBetErrorCode =
  | "NOT_BETTING"
  | "INVALID_DOOR"
  | "INVALID_AMOUNT"
  | "USER_LIMIT"
  | "TABLE_RISK_CAP"
  | "INSUFFICIENT_AVAILABLE"
  | "NO_PREVIOUS_BETS"
  | "NO_CURRENT_BETS"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "TABLE_NOT_FOUND"
  | "LEDGER_REJECTED";

export class XocDiaBetError extends Error {
  readonly code: XocDiaBetErrorCode;
  readonly status: number;
  readonly door?: XocDiaDoor;

  constructor(
    code: XocDiaBetErrorCode,
    message: string,
    extra: { status?: number; door?: XocDiaDoor } = {}
  ) {
    super(message);
    this.name = "XocDiaBetError";
    this.code = code;
    this.status = extra.status ?? 400;
    this.door = extra.door;
  }
}

export type DoorTotals = Record<XocDiaDoor, number>;

export type XocDiaPublicTableSnapshot = XocDiaSnapshot & {
  doorTotals: DoorTotals;
};

export type AcceptedBet = {
  door: XocDiaDoor;
  amount: number;
  userDoorStake: number;
  tableDoorTotal: number;
  idempotencyKey: string;
  journalId: string;
  replayed: boolean;
};

export type RejectedDoor = {
  door: XocDiaDoor;
  code: XocDiaBetErrorCode;
  message: string;
};

export type PlaceBetResult = {
  accepted: AcceptedBet;
  wallet: WalletSnapshot;
  myBets: DoorTotals;
  snapshot: XocDiaPublicTableSnapshot;
};

export type MultiBetResult = {
  accepted: AcceptedBet[];
  rejected: RejectedDoor[];
  wallet: WalletSnapshot;
  myBets: DoorTotals;
  snapshot: XocDiaPublicTableSnapshot;
};

export type PlaceBetInput = {
  userId: string;
  door: unknown;
  amount: unknown;
  idempotencyKey?: string;
  actor?: string;
};

type StoredBet = {
  userId: string;
  door: XocDiaDoor;
  amount: number;
  seq: number;
};

type IdempotentRecord = {
  payloadHash: string;
  result: PlaceBetResult | MultiBetResult;
};

type TableState = {
  fsm: XocDiaSessionFsm;
  bets: StoredBet[];
  previous: Map<string, DoorTotals>;
  seq: number;
  queue: Promise<void>;
  idempotency: Map<string, IdempotentRecord>;
};

const tables = new Map<string, TableState>();
let ledgerPool: DbPool | undefined;
let publisher: RedisClientType | undefined;
let publisherReady: Promise<RedisClientType> | undefined;

export function isXocDiaDoor(value: string): value is XocDiaDoor {
  return (XOC_DIA_DOORS as readonly string[]).includes(value);
}

export function emptyDoorTotals(): DoorTotals {
  return {
    EVEN: 0,
    ODD: 0,
    FOUR_RED: 0,
    FOUR_WHITE: 0,
    THREE_RED: 0,
    THREE_WHITE: 0
  };
}

export function bindXocDiaLedger(pool: DbPool): void {
  ledgerPool = pool;
}

function requirePool(): DbPool {
  if (!ledgerPool) {
    throw new Error("Xóc Đĩa betting ledger pool is not bound");
  }
  return ledgerPool;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function parseDoor(value: unknown): XocDiaDoor {
  if (typeof value !== "string" || !isXocDiaDoor(value)) {
    throw new XocDiaBetError("INVALID_DOOR", "Door must be one of the six Xóc Đĩa doors");
  }
  return value;
}

function parseStake(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) return Number(value);
  throw new XocDiaBetError("INVALID_AMOUNT", "Stake must be a positive integer xu amount");
}

function requireIdempotencyKey(key: string | undefined, fallback: string): string {
  const value = (key ?? fallback).trim();
  if (!value) {
    throw new XocDiaBetError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency key is required");
  }
  if (value.length > 128) {
    throw new XocDiaBetError("IDEMPOTENCY_CONFLICT", "Idempotency key is too long");
  }
  return value;
}

function userLimit(door: XocDiaDoor, config: XocDiaGameConfig): number {
  if (door === "EVEN" || door === "ODD") return config.userMaxEvenOdd;
  if (door === "THREE_RED" || door === "THREE_WHITE") return config.userMaxThreeOne;
  return config.userMaxFourSame;
}

function tableCap(door: XocDiaDoor, config: XocDiaGameConfig): number | undefined {
  if (door === "FOUR_RED") return config.tableMaxFourRed;
  if (door === "FOUR_WHITE") return config.tableMaxFourWhite;
  return undefined;
}

function userDoorStake(table: TableState, userId: string, door: XocDiaDoor): number {
  return table.bets
    .filter((bet) => bet.userId === userId && bet.door === door)
    .reduce((sum, bet) => sum + bet.amount, 0);
}

function tableDoorTotal(table: TableState, door: XocDiaDoor): number {
  return table.bets.filter((bet) => bet.door === door).reduce((sum, bet) => sum + bet.amount, 0);
}

function playerTotals(table: TableState, userId: string): DoorTotals {
  const totals = emptyDoorTotals();
  for (const bet of table.bets) {
    if (bet.userId === userId) totals[bet.door] += bet.amount;
  }
  return totals;
}

function tableTotals(table: TableState): DoorTotals {
  const totals = emptyDoorTotals();
  for (const bet of table.bets) totals[bet.door] += bet.amount;
  return totals;
}

function cloneTotals(source: DoorTotals): DoorTotals {
  return { ...source };
}

function enqueue<T>(table: TableState, work: () => Promise<T>): Promise<T> {
  const run = table.queue.then(work, work);
  table.queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function requireTable(tableId: string): TableState {
  const table = tables.get(tableId);
  if (!table) {
    throw new XocDiaBetError("TABLE_NOT_FOUND", `Xóc Đĩa table ${tableId} was not found`, {
      status: 404
    });
  }
  return table;
}

function assertStakeRules(amount: number, config: XocDiaGameConfig): void {
  if (amount < config.minBet || amount % config.stakeStep !== 0) {
    throw new XocDiaBetError(
      "INVALID_AMOUNT",
      `Stake must be at least ${config.minBet} and a multiple of ${config.stakeStep}`
    );
  }
}

function assertCaps(
  table: TableState,
  userId: string,
  door: XocDiaDoor,
  amount: number,
  config: XocDiaGameConfig
): void {
  const nextUser = userDoorStake(table, userId, door) + amount;
  const limit = userLimit(door, config);
  if (nextUser > limit) {
    throw new XocDiaBetError(
      "USER_LIMIT",
      `Bet would exceed the personal limit ${limit} on ${door}`,
      { door }
    );
  }
  const cap = tableCap(door, config);
  if (cap !== undefined) {
    const nextTable = tableDoorTotal(table, door) + amount;
    if (nextTable > cap) {
      throw new XocDiaBetError(
        "TABLE_RISK_CAP",
        `Bet would exceed the table risk cap ${cap} on ${door}`,
        { door }
      );
    }
  }
}

function mapLedgerError(error: unknown): never {
  if (error instanceof LedgerError && error.code === "INSUFFICIENT_AVAILABLE") {
    throw new XocDiaBetError("INSUFFICIENT_AVAILABLE", "Available xu is too low to lock this bet");
  }
  if (error instanceof LedgerError) {
    throw new XocDiaBetError("LEDGER_REJECTED", error.message, { status: error.status });
  }
  throw error;
}

/** Public table view. Never includes the FSM instance, hidden coins, or the server seed. */
export function publicXocDiaSnapshot(tableId: string): XocDiaPublicTableSnapshot {
  const table = requireTable(tableId);
  const snapshot = table.fsm.gameSnapshot();
  return {
    game: snapshot.game,
    sessionId: snapshot.sessionId,
    tableId: snapshot.tableId,
    phase: snapshot.phase,
    housePhase: snapshot.housePhase,
    round: snapshot.round,
    acceptsBets: snapshot.acceptsBets,
    durationMs: snapshot.durationMs,
    serverSeedHash: snapshot.serverSeedHash,
    coins: snapshot.coins,
    outcome: snapshot.outcome,
    doorTotals: tableTotals(table)
  };
}

export function serializePublicXocDiaSnapshot(tableId: string): string {
  const snapshot = publicXocDiaSnapshot(tableId);
  const json = JSON.stringify(snapshot);
  assertPublicPayload(json, snapshot.phase);
  return json;
}

function assertPublicPayload(json: string, phase: XocDiaPhase): void {
  if (json.includes("serverSeed\"") || json.includes("committedCoins") || json.includes("XocDiaSessionFsm")) {
    throw new Error("public Xóc Đĩa payload leaked a private FSM field");
  }
  if (phase !== "OPENING" && /"coins":\s*\[/.test(json)) {
    throw new Error("public Xóc Đĩa payload leaked coins before OPENING");
  }
}

async function ensurePublisher(): Promise<RedisClientType> {
  if (publisher?.isOpen) return publisher;
  if (!publisherReady) {
    publisherReady = (async () => {
      const client = createClient({ url: redisUrl() }) as RedisClientType;
      client.on("error", (error) => {
        console.error("xoc-dia betting redis publisher error", error);
      });
      await client.connect();
      publisher = client;
      return client;
    })();
  }
  return publisherReady;
}

export async function publishPublicXocDiaSnapshot(tableId: string): Promise<string> {
  const json = serializePublicXocDiaSnapshot(tableId);
  const snapshot = JSON.parse(json) as XocDiaPublicTableSnapshot;
  const message = {
    target: "room" as const,
    roomId: tableId,
    payload: {
      type: "xoc-dia.snapshot",
      ...snapshot
    },
    publishedAt: Date.now(),
    originInstanceId: "game-workers"
  };
  const wire = JSON.stringify(message);
  assertPublicPayload(wire, snapshot.phase);
  try {
    const client = await ensurePublisher();
    await client.publish(tableChannel(tableId), wire);
  } catch (error) {
    console.error("xoc-dia snapshot publish failed", error);
  }
  return wire;
}

export async function closeXocDiaPublisher(): Promise<void> {
  const client = publisher;
  publisher = undefined;
  publisherReady = undefined;
  if (!client) return;
  try {
    if (client.isOpen) await client.quit();
  } catch {
    client.disconnect();
  }
}

export function resetXocDiaTables(): void {
  tables.clear();
}

export function getXocDiaTable(tableId: string): XocDiaSessionFsm {
  return requireTable(tableId).fsm;
}

export function createXocDiaTable(options: XocDiaFsmOptions): XocDiaPublicTableSnapshot {
  const fsm = createXocDiaSessionFsm(options);
  tables.set(options.tableId, {
    fsm,
    bets: [],
    previous: new Map(),
    seq: 0,
    queue: Promise.resolve(),
    idempotency: new Map()
  });
  return publicXocDiaSnapshot(options.tableId);
}

export function getOrCreateXocDiaTable(options: XocDiaFsmOptions): XocDiaPublicTableSnapshot {
  if (!tables.has(options.tableId)) return createXocDiaTable(options);
  return publicXocDiaSnapshot(options.tableId);
}

function rotatePreviousBets(table: TableState): void {
  const users = new Set(table.bets.map((bet) => bet.userId));
  table.previous.clear();
  for (const userId of users) {
    table.previous.set(userId, playerTotals(table, userId));
  }
  table.bets = [];
}

export async function advanceXocDiaTable(tableId: string): Promise<XocDiaPublicTableSnapshot> {
  const table = requireTable(tableId);
  return enqueue(table, async () => {
    const from = table.fsm.getGamePhase();
    table.fsm.advanceGame();
    if (from === "BETTING") rotatePreviousBets(table);
    const snapshot = publicXocDiaSnapshot(tableId);
    await publishPublicXocDiaSnapshot(tableId);
    return snapshot;
  });
}

export async function startXocDiaBetting(tableId: string): Promise<XocDiaPublicTableSnapshot> {
  const table = requireTable(tableId);
  if (table.fsm.getGamePhase() !== "SHAKING") {
    throw new XocDiaBetError("NOT_BETTING", "Table is not in SHAKING");
  }
  return advanceXocDiaTable(tableId);
}

async function lockStake(input: {
  userId: string;
  amount: number;
  idempotencyKey: string;
  businessRef: string;
  actor: string;
}): Promise<{ journalId: string; replayed: boolean; wallet: WalletSnapshot }> {
  try {
    const locked = await lockFunds(requirePool(), {
      idempotencyKey: input.idempotencyKey,
      userId: input.userId,
      amount: input.amount,
      businessRef: input.businessRef,
      actor: input.actor
    });
    return { journalId: locked.journalId, replayed: locked.replayed, wallet: locked.wallet };
  } catch (error) {
    mapLedgerError(error);
  }
}

async function placeBetLocked(
  table: TableState,
  input: {
    userId: string;
    door: XocDiaDoor;
    amount: number;
    idempotencyKey: string;
    actor: string;
  }
): Promise<PlaceBetResult> {
  const payloadHash = sha256(
    JSON.stringify({
      op: "place",
      userId: input.userId,
      door: input.door,
      amount: input.amount,
      round: table.fsm.getRound(),
      tableId: table.fsm.tableId
    })
  );
  const existing = table.idempotency.get(input.idempotencyKey);
  if (existing) {
    if (existing.payloadHash !== payloadHash) {
      throw new XocDiaBetError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was reused with a different payload",
        { status: 409 }
      );
    }
    const replayed = existing.result as PlaceBetResult;
    return {
      ...replayed,
      accepted: { ...replayed.accepted, replayed: true }
    };
  }

  if (!table.fsm.canAcceptBets()) {
    throw new XocDiaBetError("NOT_BETTING", "Xóc Đĩa accepts bets only while the session is BETTING");
  }

  const config = getXocDiaGameConfig();
  assertStakeRules(input.amount, config);
  assertCaps(table, input.userId, input.door, input.amount, config);

  table.seq += 1;
  const seq = table.seq;
  const businessRef = `xoc-dia:${table.fsm.sessionId}:${table.fsm.getRound()}:${input.userId}:${seq}`;
  const locked = await lockStake({
    userId: input.userId,
    amount: input.amount,
    idempotencyKey: input.idempotencyKey,
    businessRef,
    actor: input.actor
  });

  if (!table.fsm.canAcceptBets()) {
    await refund(requirePool(), {
      idempotencyKey: `xoc-dia:refund-late:${input.idempotencyKey}`.slice(0, 128),
      userId: input.userId,
      amount: input.amount,
      businessRef: `${businessRef}:late`,
      actor: input.actor
    });
    throw new XocDiaBetError("NOT_BETTING", "Bet arrived after the table left BETTING");
  }

  if (!locked.replayed) {
    table.bets.push({
      userId: input.userId,
      door: input.door,
      amount: input.amount,
      seq
    });
  }

  const result: PlaceBetResult = {
    accepted: {
      door: input.door,
      amount: input.amount,
      userDoorStake: userDoorStake(table, input.userId, input.door),
      tableDoorTotal: tableDoorTotal(table, input.door),
      idempotencyKey: input.idempotencyKey,
      journalId: locked.journalId,
      replayed: locked.replayed
    },
    wallet: locked.wallet,
    myBets: playerTotals(table, input.userId),
    snapshot: publicXocDiaSnapshot(table.fsm.tableId)
  };
  table.idempotency.set(input.idempotencyKey, { payloadHash, result });
  await publishPublicXocDiaSnapshot(table.fsm.tableId);
  return result;
}

export async function placeXocDiaBet(tableId: string, input: PlaceBetInput): Promise<PlaceBetResult> {
  const table = requireTable(tableId);
  const door = parseDoor(input.door);
  const amount = parseStake(input.amount);
  return enqueue(table, async () => {
    const fallback = `xoc-dia:lock:${table.fsm.sessionId}:${table.fsm.getRound()}:${input.userId}:${table.seq + 1}`;
    const idempotencyKey = requireIdempotencyKey(input.idempotencyKey, fallback);
    return placeBetLocked(table, {
      userId: input.userId,
      door,
      amount,
      idempotencyKey,
      actor: input.actor ?? "xoc-dia"
    });
  });
}

async function applyDoorAmounts(
  table: TableState,
  userId: string,
  amounts: DoorTotals,
  actor: string,
  keyPrefix: string
): Promise<MultiBetResult> {
  const accepted: AcceptedBet[] = [];
  const rejected: RejectedDoor[] = [];

  for (const door of XOC_DIA_DOORS) {
    const amount = amounts[door];
    if (amount <= 0) continue;
    table.seq += 1;
    const idempotencyKey = `${keyPrefix}:${door}:${table.seq}`.slice(0, 128);
    try {
      const placed = await placeBetLocked(table, {
        userId,
        door,
        amount,
        idempotencyKey,
        actor
      });
      accepted.push(placed.accepted);
    } catch (error) {
      if (error instanceof XocDiaBetError) {
        rejected.push({ door, code: error.code, message: error.message });
        continue;
      }
      throw error;
    }
  }

  const wallet = await getWallet(requirePool(), userId);
  return {
    accepted,
    rejected,
    wallet,
    myBets: playerTotals(table, userId),
    snapshot: publicXocDiaSnapshot(table.fsm.tableId)
  };
}

export async function rebetXocDia(
  tableId: string,
  input: { userId: string; idempotencyKey?: string; actor?: string }
): Promise<MultiBetResult> {
  const table = requireTable(tableId);
  return enqueue(table, async () => {
    if (!table.fsm.canAcceptBets()) {
      throw new XocDiaBetError("NOT_BETTING", "Xóc Đĩa accepts rebet only while the session is BETTING");
    }
    const previous = table.previous.get(input.userId);
    if (!previous || XOC_DIA_DOORS.every((door) => previous[door] <= 0)) {
      throw new XocDiaBetError("NO_PREVIOUS_BETS", "No previous accepted bets on this table to rebet");
    }
    const keyPrefix = requireIdempotencyKey(
      input.idempotencyKey,
      `xoc-dia:rebet:${table.fsm.sessionId}:${table.fsm.getRound()}:${input.userId}`
    );
    const payloadHash = sha256(
      JSON.stringify({ op: "rebet", userId: input.userId, round: table.fsm.getRound(), previous })
    );
    const existing = table.idempotency.get(keyPrefix);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new XocDiaBetError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key was reused with a different payload",
          { status: 409 }
        );
      }
      return existing.result as MultiBetResult;
    }
    const result = await applyDoorAmounts(
      table,
      input.userId,
      cloneTotals(previous),
      input.actor ?? "xoc-dia",
      keyPrefix
    );
    table.idempotency.set(keyPrefix, { payloadHash, result });
    return result;
  });
}

export async function doubleXocDiaBets(
  tableId: string,
  input: { userId: string; idempotencyKey?: string; actor?: string }
): Promise<MultiBetResult> {
  const table = requireTable(tableId);
  return enqueue(table, async () => {
    if (!table.fsm.canAcceptBets()) {
      throw new XocDiaBetError("NOT_BETTING", "Xóc Đĩa accepts x2 only while the session is BETTING");
    }
    const current = playerTotals(table, input.userId);
    if (XOC_DIA_DOORS.every((door) => current[door] <= 0)) {
      throw new XocDiaBetError("NO_CURRENT_BETS", "No current bets on this table to double");
    }
    const keyPrefix = requireIdempotencyKey(
      input.idempotencyKey,
      `xoc-dia:x2:${table.fsm.sessionId}:${table.fsm.getRound()}:${input.userId}:${table.seq + 1}`
    );
    const payloadHash = sha256(
      JSON.stringify({ op: "x2", userId: input.userId, round: table.fsm.getRound(), current })
    );
    const existing = table.idempotency.get(keyPrefix);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new XocDiaBetError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key was reused with a different payload",
          { status: 409 }
        );
      }
      return existing.result as MultiBetResult;
    }
    const result = await applyDoorAmounts(
      table,
      input.userId,
      current,
      input.actor ?? "xoc-dia",
      keyPrefix
    );
    table.idempotency.set(keyPrefix, { payloadHash, result });
    return result;
  });
}

export function xocDiaPlayerBets(tableId: string, userId: string): DoorTotals {
  return playerTotals(requireTable(tableId), userId);
}
