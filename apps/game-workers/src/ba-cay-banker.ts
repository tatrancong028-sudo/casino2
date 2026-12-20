import { randomUUID } from "node:crypto";
import { getWallet, LedgerError } from "@casino/ledger";
import {
  asBigInt,
  compareBaCayHands,
  scoreBaCayHand,
  type Card,
  type DbPool
} from "@casino/shared";
import { createClient, type RedisClientType } from "redis";
import { BankerError } from "./errors.js";
import type { PvpRoom, RoomManager, RoomPlayer } from "./rooms.js";

/** Spec 3C-T01: min xu to hold Chương is 40 × table min bet. */
export const BANKER_MIN_STAKE_MULTIPLIER = 40;

export type BaCayBankerReason =
  | "assigned"
  | "taken"
  | "sold"
  | "rotated"
  | "below-min"
  | "left"
  | "cleared";

export type BaCayBankerState = {
  roomId: string;
  bankerUserId: string | null;
  bankerSeat: number | null;
  bankerMinXu: number;
  rotateOnTen: boolean;
  reason: BaCayBankerReason;
  updatedAt: number;
};

export type BaCayHandInput = {
  userId: string;
  cards: readonly Card[];
};

export type BaCayBankerManagerOptions = {
  pool: DbPool;
  rooms: RoomManager;
  redisUrl?: string;
  keyPrefix?: string;
  rotateOnTen?: boolean;
  now?: () => number;
};

type StoredBanker = BaCayBankerState;

function redisUrl(fallback = "redis://localhost:6379"): string {
  return process.env.REDIS_URL ?? fallback;
}

function requireId(value: string, field: string): string {
  const id = value.trim();
  if (!id) throw new BankerError("INVALID_ID", `${field} is required`);
  return id;
}

export function bankerMinXu(stakeXu: number): number {
  return stakeXu * BANKER_MIN_STAKE_MULTIPLIER;
}

export function createBaCayBankerManager(options: BaCayBankerManagerOptions) {
  const pool = options.pool;
  const rooms = options.rooms;
  const prefix = options.keyPrefix ?? "bacay";
  const defaultRotateOnTen = options.rotateOnTen ?? true;
  const now = options.now ?? (() => Date.now());
  const url = options.redisUrl ?? redisUrl();

  const redis = createClient({ url }) as RedisClientType;
  redis.on("error", (error) => {
    console.error("ba cay banker redis error", error);
  });

  let connecting: Promise<void> | undefined;

  async function ensureRedis(): Promise<RedisClientType> {
    if (redis.isOpen) return redis;
    connecting ??= redis.connect().then(() => undefined);
    await connecting;
    return redis;
  }

  function stateKey(roomId: string): string {
    return `${prefix}:banker:${roomId}`;
  }

  function lockKey(roomId: string): string {
    return `${prefix}:lock:${roomId}`;
  }

  async function withLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const client = await ensureRedis();
    const token = randomUUID();
    const key = lockKey(roomId);
    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline) {
      const acquired = await client.set(key, token, { NX: true, PX: 4_000 });
      if (acquired) {
        try {
          return await fn();
        } finally {
          const current = await client.get(key);
          if (current === token) await client.del(key);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new BankerError("ROOM_BUSY", "Banker state is busy", 409);
  }

  async function readState(roomId: string): Promise<StoredBanker | null> {
    const client = await ensureRedis();
    const raw = await client.get(stateKey(roomId));
    if (!raw) return null;
    return JSON.parse(raw) as StoredBanker;
  }

  async function writeState(state: StoredBanker): Promise<void> {
    const client = await ensureRedis();
    await client.set(stateKey(state.roomId), JSON.stringify(state), { EX: 300 });
  }

  async function loadBaCayRoom(roomId: string): Promise<PvpRoom> {
    const room = await rooms.getRoom(roomId);
    if (room.gameCode !== "ba-cay") {
      throw new BankerError("NOT_BA_CAY", "Banker management is only for Ba Cây tables");
    }
    return room;
  }

  async function bankrollXu(userId: string): Promise<bigint> {
    try {
      const wallet = await getWallet(pool, userId);
      return asBigInt(wallet.available) + asBigInt(wallet.locked);
    } catch (error) {
      if (error instanceof LedgerError && error.code === "WALLET_NOT_FOUND") {
        throw new BankerError("WALLET_NOT_FOUND", "Wallet not found", 404);
      }
      throw error;
    }
  }

  async function meetsBankerMin(userId: string, minXu: number): Promise<boolean> {
    return (await bankrollXu(userId)) >= BigInt(minXu);
  }

  async function assertBankerMin(userId: string, minXu: number): Promise<void> {
    if (!(await meetsBankerMin(userId, minXu))) {
      throw new BankerError(
        "INSUFFICIENT_BALANCE",
        "Available xu is below the Ba Cây banker minimum",
        403
      );
    }
  }

  function seated(room: PvpRoom, userId: string): RoomPlayer | undefined {
    return room.players.find((player) => player.userId === userId);
  }

  function requireSeated(room: PvpRoom, userId: string): RoomPlayer {
    const player = seated(room, userId);
    if (!player) throw new BankerError("NOT_SEATED", "Player is not seated at this table", 409);
    return player;
  }

  function playersBySeat(room: PvpRoom): RoomPlayer[] {
    return room.players.slice().sort((left, right) => left.seat - right.seat);
  }

  async function eligibleUserIds(room: PvpRoom, minXu: number): Promise<Set<string>> {
    const eligible = new Set<string>();
    for (const player of room.players) {
      if (await meetsBankerMin(player.userId, minXu)) eligible.add(player.userId);
    }
    return eligible;
  }

  function nextClockwise(
    room: PvpRoom,
    fromSeat: number,
    eligible: Set<string>,
    skipUserId?: string
  ): RoomPlayer | null {
    const ordered = playersBySeat(room);
    const after = ordered.filter((player) => player.seat > fromSeat);
    const wrapped = ordered.filter((player) => player.seat <= fromSeat);
    for (const player of [...after, ...wrapped]) {
      if (skipUserId && player.userId === skipUserId) continue;
      if (eligible.has(player.userId)) return player;
    }
    return null;
  }

  function lowestEligible(room: PvpRoom, eligible: Set<string>): RoomPlayer | null {
    return playersBySeat(room).find((player) => eligible.has(player.userId)) ?? null;
  }

  function snapshot(
    room: PvpRoom,
    current: StoredBanker | null,
    banker: RoomPlayer | null,
    reason: BaCayBankerReason,
    rotateOnTen: boolean
  ): StoredBanker {
    return {
      roomId: room.id,
      bankerUserId: banker?.userId ?? null,
      bankerSeat: banker?.seat ?? current?.bankerSeat ?? null,
      bankerMinXu: bankerMinXu(room.stakeXu),
      rotateOnTen,
      reason,
      updatedAt: now()
    };
  }

  async function transferIfNeeded(
    room: PvpRoom,
    current: StoredBanker,
    rotateOnTen: boolean
  ): Promise<StoredBanker> {
    const minXu = bankerMinXu(room.stakeXu);
    const eligible = await eligibleUserIds(room, minXu);
    const holder = current.bankerUserId ? seated(room, current.bankerUserId) : undefined;
    const holderOk = Boolean(holder && current.bankerUserId && eligible.has(current.bankerUserId));
    if (holder && holderOk) {
      return snapshot(room, current, holder, current.reason, rotateOnTen);
    }
    if (!current.bankerUserId) {
      const first = lowestEligible(room, eligible);
      return snapshot(room, current, first, first ? "assigned" : "cleared", rotateOnTen);
    }
    const fromSeat = holder?.seat ?? current.bankerSeat ?? -1;
    const reason: BaCayBankerReason = holder ? "below-min" : "left";
    const next = nextClockwise(room, fromSeat, eligible, current.bankerUserId);
    return snapshot(room, current, next, next ? reason : "cleared", rotateOnTen);
  }

  async function assignIfEmpty(
    room: PvpRoom,
    current: StoredBanker | null,
    rotateOnTen: boolean
  ): Promise<StoredBanker> {
    if (current?.bankerUserId) {
      return transferIfNeeded(room, current, rotateOnTen);
    }
    const eligible = await eligibleUserIds(room, bankerMinXu(room.stakeXu));
    const first = lowestEligible(room, eligible);
    return snapshot(room, current, first, first ? "assigned" : "cleared", rotateOnTen);
  }

  async function syncUnlocked(roomId: string): Promise<StoredBanker> {
    const room = await loadBaCayRoom(roomId);
    const current = await readState(roomId);
    const rotateOnTen = current?.rotateOnTen ?? defaultRotateOnTen;
    const next = current
      ? await transferIfNeeded(room, current, rotateOnTen)
      : await assignIfEmpty(room, current, rotateOnTen);
    await writeState(next);
    return next;
  }

  async function openTable(input: {
    roomId: string;
    rotateOnTen?: boolean;
  }): Promise<BaCayBankerState> {
    const roomId = requireId(input.roomId, "roomId");
    await ensureRedis();
    return withLock(roomId, async () => {
      const room = await loadBaCayRoom(roomId);
      const current = await readState(roomId);
      const rotateOnTen = input.rotateOnTen ?? current?.rotateOnTen ?? defaultRotateOnTen;
      const next = await assignIfEmpty(room, current, rotateOnTen);
      await writeState(next);
      return next;
    });
  }

  async function getState(roomId: string): Promise<BaCayBankerState> {
    const id = requireId(roomId, "roomId");
    await ensureRedis();
    return withLock(id, () => syncUnlocked(id));
  }

  async function setRotateOnTen(roomId: string, rotateOnTen: boolean): Promise<BaCayBankerState> {
    const id = requireId(roomId, "roomId");
    await ensureRedis();
    return withLock(id, async () => {
      const synced = await syncUnlocked(id);
      const next = { ...synced, rotateOnTen, updatedAt: now() };
      await writeState(next);
      return next;
    });
  }

  async function takeBanker(input: { roomId: string; userId: string }): Promise<BaCayBankerState> {
    const roomId = requireId(input.roomId, "roomId");
    const userId = requireId(input.userId, "userId");
    await ensureRedis();
    return withLock(roomId, async () => {
      const room = await loadBaCayRoom(roomId);
      const player = requireSeated(room, userId);
      const stored = await readState(roomId);
      const rotateOnTen = stored?.rotateOnTen ?? defaultRotateOnTen;
      const current = stored
        ? await transferIfNeeded(room, stored, rotateOnTen)
        : snapshot(room, stored, null, "cleared", rotateOnTen);
      await assertBankerMin(userId, current.bankerMinXu);
      if (current.bankerUserId && current.bankerUserId !== userId) {
        throw new BankerError("BANKER_HELD", "Another player already holds the banker role", 409);
      }
      const next = snapshot(room, current, player, "taken", current.rotateOnTen);
      await writeState(next);
      return next;
    });
  }

  async function sellBanker(input: {
    roomId: string;
    fromUserId: string;
    toUserId: string;
  }): Promise<BaCayBankerState> {
    const roomId = requireId(input.roomId, "roomId");
    const fromUserId = requireId(input.fromUserId, "fromUserId");
    const toUserId = requireId(input.toUserId, "toUserId");
    await ensureRedis();
    return withLock(roomId, async () => {
      const room = await loadBaCayRoom(roomId);
      const buyer = requireSeated(room, toUserId);
      requireSeated(room, fromUserId);
      const stored = await readState(roomId);
      const rotateOnTen = stored?.rotateOnTen ?? defaultRotateOnTen;
      const current = stored
        ? await transferIfNeeded(room, stored, rotateOnTen)
        : snapshot(room, stored, null, "cleared", rotateOnTen);
      if (current.bankerUserId !== fromUserId) {
        throw new BankerError("NOT_BANKER", "Only the current banker can sell the role", 409);
      }
      if (fromUserId === toUserId) {
        throw new BankerError("INVALID_SALE", "Banker cannot sell the role to themselves");
      }
      await assertBankerMin(toUserId, current.bankerMinXu);
      const next = snapshot(room, current, buyer, "sold", current.rotateOnTen);
      await writeState(next);
      return next;
    });
  }

  function handMultiplier(cards: readonly Card[]): number {
    const score = scoreBaCayHand(cards);
    if (score.sap) return 3;
    if (score.points === 10) return 2;
    return 1;
  }

  function clockwiseDistance(fromSeat: number, seat: number, maxPlayers: number): number {
    const delta = (seat - fromSeat + maxPlayers) % maxPlayers;
    return delta === 0 ? maxPlayers : delta;
  }

  async function rotateAfterHand(input: {
    roomId: string;
    hands: readonly BaCayHandInput[];
  }): Promise<BaCayBankerState> {
    const roomId = requireId(input.roomId, "roomId");
    await ensureRedis();
    return withLock(roomId, async () => {
      const room = await loadBaCayRoom(roomId);
      const stored = await readState(roomId);
      const rotateOnTen = stored?.rotateOnTen ?? defaultRotateOnTen;
      let current = stored
        ? await transferIfNeeded(
            room,
            stored,
            rotateOnTen
          )
        : await assignIfEmpty(room, stored, rotateOnTen);

      const handBankerId = stored?.bankerUserId ?? current.bankerUserId;
      if (current.rotateOnTen && handBankerId) {
        const hands = new Map(input.hands.map((hand) => [hand.userId, hand.cards]));
        const bankerCards = hands.get(handBankerId);
        if (!bankerCards) {
          throw new BankerError("MISSING_HAND", "Banker hand is required to apply the 10-point rule");
        }
        scoreBaCayHand(bankerCards);

        const bankerSeat =
          seated(room, handBankerId)?.seat ?? stored?.bankerSeat ?? current.bankerSeat ?? 0;
        const eligible = await eligibleUserIds(room, current.bankerMinXu);
        const candidates: Array<{ player: RoomPlayer; multiplier: number; distance: number }> = [];

        for (const player of room.players) {
          if (player.userId === handBankerId) continue;
          const cards = hands.get(player.userId);
          if (!cards) continue;
          const score = scoreBaCayHand(cards);
          if (!(score.points === 10 || score.sap)) continue;
          if (compareBaCayHands(cards, bankerCards) <= 0) continue;
          if (!eligible.has(player.userId)) continue;
          candidates.push({
            player,
            multiplier: handMultiplier(cards),
            distance: clockwiseDistance(bankerSeat, player.seat, room.maxPlayers)
          });
        }

        candidates.sort((left, right) => {
          if (right.multiplier !== left.multiplier) return right.multiplier - left.multiplier;
          return left.distance - right.distance;
        });

        const winner = candidates[0]?.player;
        if (winner) {
          current = snapshot(room, current, winner, "rotated", current.rotateOnTen);
        }
      }

      current = await transferIfNeeded(room, current, current.rotateOnTen);
      await writeState(current);
      return current;
    });
  }

  async function refresh(roomId: string): Promise<BaCayBankerState> {
    return getState(roomId);
  }

  async function leaveTable(input: { roomId: string; userId: string }): Promise<{
    room: PvpRoom | null;
    banker: BaCayBankerState | null;
  }> {
    const roomId = requireId(input.roomId, "roomId");
    const userId = requireId(input.userId, "userId");
    const room = await rooms.leaveRoom({ userId, roomId });
    if (!room || room.players.length === 0) {
      const client = await ensureRedis();
      await client.del(stateKey(roomId));
      return { room, banker: null };
    }
    const banker = await refresh(roomId);
    return { room, banker };
  }

  async function close(): Promise<void> {
    if (!redis.isOpen) return;
    try {
      await redis.quit();
    } catch {
      redis.disconnect();
    }
  }

  return {
    openTable,
    getState,
    setRotateOnTen,
    takeBanker,
    sellBanker,
    rotateAfterHand,
    refresh,
    leaveTable,
    close
  };
}

export type BaCayBankerManager = ReturnType<typeof createBaCayBankerManager>;
