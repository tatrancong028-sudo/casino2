import { randomUUID } from "node:crypto";
import { getWallet, LedgerError } from "@casino/ledger";
import { asBigInt, type DbPool } from "@casino/shared";
import { createClient, type RedisClientType } from "redis";
import { RoomError } from "./errors.js";
import {
  isPvpGame,
  listStakeLevels,
  stakeLevel,
  tableSpec,
  type PvpGameCode,
  type StakeLevel
} from "./stakes.js";

export const DEFAULT_EMPTY_TTL_MS = 30_000;
export const DEFAULT_IDLE_TTL_MS = 120_000;
export const TABLE_CHANNEL_PREFIX = "ws:table:";

export type RoomStatus = "waiting" | "playing" | "closed";

export type RoomPlayer = {
  userId: string;
  seat: number;
  joinedAt: number;
  lastSeenAt: number;
};

export type PvpRoom = {
  id: string;
  gameCode: PvpGameCode;
  stakeXu: number;
  minBalanceXu: number;
  minPlayers: number;
  maxPlayers: number;
  status: RoomStatus;
  hostUserId: string;
  players: RoomPlayer[];
  createdAt: number;
  lastActivityAt: number;
};

export type RoomManagerOptions = {
  pool: DbPool;
  redisUrl?: string;
  keyPrefix?: string;
  emptyTtlMs?: number;
  idleTtlMs?: number;
  instanceId?: string;
  now?: () => number;
};

export type CreateRoomInput = {
  userId: string;
  gameCode: string;
  stakeXu: number;
};

export type JoinRoomInput = {
  userId: string;
  roomId: string;
};

export type QuickJoinInput = {
  userId: string;
  gameCode: string;
  stakeXu: number;
};

export type SweepResult = {
  removed: string[];
};

type FanoutMessage = {
  target: "room";
  roomId: string;
  payload: unknown;
  publishedAt: number;
  originInstanceId: string;
};

function redisUrl(fallback = "redis://localhost:6379"): string {
  return process.env.REDIS_URL ?? fallback;
}

function requireId(value: string, field: string): string {
  const id = value.trim();
  if (!id) throw new RoomError("INVALID_ID", `${field} is required`);
  return id;
}

function parseStakeXu(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) return Number(value);
  throw new RoomError("INVALID_STAKE", "stakeXu must be a positive integer");
}

export function createRoomManager(options: RoomManagerOptions) {
  const pool = options.pool;
  const prefix = options.keyPrefix ?? "pvp";
  const emptyTtlMs = options.emptyTtlMs ?? envMs("PVP_EMPTY_TTL_MS", DEFAULT_EMPTY_TTL_MS);
  const idleTtlMs = options.idleTtlMs ?? envMs("PVP_IDLE_TTL_MS", DEFAULT_IDLE_TTL_MS);
  const instanceId = options.instanceId ?? randomUUID();
  const now = options.now ?? (() => Date.now());
  const url = options.redisUrl ?? redisUrl();

  const redis = createClient({ url }) as RedisClientType;
  redis.on("error", (error) => {
    console.error("pvp room redis error", error);
  });

  let connecting: Promise<void> | undefined;

  async function ensureRedis(): Promise<RedisClientType> {
    if (redis.isOpen) return redis;
    connecting ??= redis.connect().then(() => undefined);
    await connecting;
    return redis;
  }

  function roomKey(roomId: string): string {
    return `${prefix}:room:${roomId}`;
  }
  function allKey(): string {
    return `${prefix}:rooms`;
  }
  function waitingKey(gameCode: string, stakeXu: number): string {
    return `${prefix}:waiting:${gameCode}:${stakeXu}`;
  }
  function seatKey(userId: string): string {
    return `${prefix}:seat:${userId}`;
  }
  function lockKey(name: string): string {
    return `${prefix}:lock:${name}`;
  }

  async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const client = await ensureRedis();
    const token = randomUUID();
    const key = lockKey(name);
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
    throw new RoomError("ROOM_BUSY", "Room is busy", 409);
  }

  async function readRoom(roomId: string): Promise<PvpRoom | null> {
    const client = await ensureRedis();
    const raw = await client.get(roomKey(roomId));
    if (!raw) return null;
    return JSON.parse(raw) as PvpRoom;
  }

  async function writeRoom(room: PvpRoom): Promise<void> {
    const client = await ensureRedis();
    const ttlSeconds = Math.max(1, Math.ceil((idleTtlMs + emptyTtlMs) / 1000) + 30);
    await client.set(roomKey(room.id), JSON.stringify(room), { EX: ttlSeconds });
    await client.sAdd(allKey(), room.id);
    const waiting = waitingKey(room.gameCode, room.stakeXu);
    if (room.status === "waiting" && room.players.length < room.maxPlayers) {
      await client.sAdd(waiting, room.id);
    } else {
      await client.sRem(waiting, room.id);
    }
  }

  async function deleteRoom(room: PvpRoom): Promise<void> {
    const client = await ensureRedis();
    await client.del(roomKey(room.id));
    await client.sRem(allKey(), room.id);
    await client.sRem(waitingKey(room.gameCode, room.stakeXu), room.id);
    for (const player of room.players) {
      const seated = await client.get(seatKey(player.userId));
      if (seated === room.id) await client.del(seatKey(player.userId));
    }
  }

  async function publishRoom(roomId: string, payload: unknown): Promise<void> {
    const client = await ensureRedis();
    const message: FanoutMessage = {
      target: "room",
      roomId,
      payload,
      publishedAt: now(),
      originInstanceId: instanceId
    };
    await client.publish(`${TABLE_CHANNEL_PREFIX}${roomId}`, JSON.stringify(message));
  }

  async function currentSeat(userId: string): Promise<string | null> {
    const client = await ensureRedis();
    return client.get(seatKey(userId));
  }

  async function assertNotSeatedElsewhere(userId: string, roomId?: string): Promise<void> {
    const seated = await currentSeat(userId);
    if (seated && seated !== roomId) {
      throw new RoomError("ALREADY_SEATED", "Player is already seated at another table", 409);
    }
  }

  async function assertMinBalance(userId: string, minBalanceXu: number): Promise<void> {
    try {
      const wallet = await getWallet(pool, userId);
      if (asBigInt(wallet.available) < BigInt(minBalanceXu)) {
        throw new RoomError(
          "INSUFFICIENT_BALANCE",
          "Available balance is below the table minimum",
          403
        );
      }
    } catch (error) {
      if (error instanceof RoomError) throw error;
      if (error instanceof LedgerError && error.code === "WALLET_NOT_FOUND") {
        throw new RoomError("WALLET_NOT_FOUND", "Wallet not found", 404);
      }
      throw error;
    }
  }

  function resolveGame(gameCode: string): PvpGameCode {
    if (!isPvpGame(gameCode)) {
      throw new RoomError("UNSUPPORTED_GAME", "Only PvP tables can be created here");
    }
    return gameCode;
  }

  function resolveStake(gameCode: PvpGameCode, stakeXu: unknown): StakeLevel {
    const amount = parseStakeXu(stakeXu);
    try {
      return stakeLevel(gameCode, amount);
    } catch {
      throw new RoomError("UNSUPPORTED_STAKE", "Stake is not a listed table level");
    }
  }

  function nextSeat(room: PvpRoom): number {
    const used = new Set(room.players.map((player) => player.seat));
    for (let seat = 0; seat < room.maxPlayers; seat += 1) {
      if (!used.has(seat)) return seat;
    }
    throw new RoomError("ROOM_FULL", "Table has no free seat", 409);
  }

  async function seatPlayer(room: PvpRoom, userId: string): Promise<PvpRoom> {
    const existing = room.players.find((player) => player.userId === userId);
    const timestamp = now();
    if (existing) {
      existing.lastSeenAt = timestamp;
      room.lastActivityAt = timestamp;
      await writeRoom(room);
      return room;
    }
    if (room.status !== "waiting" || room.players.length >= room.maxPlayers) {
      throw new RoomError("ROOM_FULL", "Table has no free seat", 409);
    }
    room.players.push({
      userId,
      seat: nextSeat(room),
      joinedAt: timestamp,
      lastSeenAt: timestamp
    });
    room.lastActivityAt = timestamp;
    const client = await ensureRedis();
    await client.set(seatKey(userId), room.id);
    await writeRoom(room);
    await publishRoom(room.id, { event: "room.joined", roomId: room.id, userId, players: room.players.length });
    return room;
  }

  async function createRoomUnlocked(input: CreateRoomInput): Promise<PvpRoom> {
    const userId = requireId(input.userId, "userId");
    const gameCode = resolveGame(input.gameCode);
    const level = resolveStake(gameCode, input.stakeXu);
    const spec = tableSpec(gameCode);
    await assertMinBalance(userId, level.minBalanceXu);
    await assertNotSeatedElsewhere(userId);

    const timestamp = now();
    const room: PvpRoom = {
      id: randomUUID(),
      gameCode,
      stakeXu: level.stakeXu,
      minBalanceXu: level.minBalanceXu,
      minPlayers: spec.minPlayers,
      maxPlayers: spec.maxPlayers,
      status: "waiting",
      hostUserId: userId,
      players: [
        {
          userId,
          seat: 0,
          joinedAt: timestamp,
          lastSeenAt: timestamp
        }
      ],
      createdAt: timestamp,
      lastActivityAt: timestamp
    };
    const client = await ensureRedis();
    await client.set(seatKey(userId), room.id);
    await writeRoom(room);
    await publishRoom(room.id, {
      event: "room.created",
      roomId: room.id,
      gameCode: room.gameCode,
      stakeXu: room.stakeXu
    });
    return room;
  }

  async function joinExisting(userId: string, roomId: string): Promise<PvpRoom> {
    return withLock(`room:${roomId}`, async () => {
      const room = await readRoom(roomId);
      if (!room || room.status === "closed") {
        throw new RoomError("ROOM_NOT_FOUND", "Table not found", 404);
      }
      await assertMinBalance(userId, room.minBalanceXu);
      await assertNotSeatedElsewhere(userId, roomId);
      return seatPlayer(room, userId);
    });
  }

  async function createRoom(input: CreateRoomInput): Promise<PvpRoom> {
    await ensureRedis();
    return withLock(`user:${requireId(input.userId, "userId")}`, () => createRoomUnlocked(input));
  }

  async function joinRoom(input: JoinRoomInput): Promise<PvpRoom> {
    const userId = requireId(input.userId, "userId");
    const roomId = requireId(input.roomId, "roomId");
    await ensureRedis();
    return withLock(`user:${userId}`, () => joinExisting(userId, roomId));
  }

  async function quickJoin(input: QuickJoinInput): Promise<PvpRoom> {
    const userId = requireId(input.userId, "userId");
    const gameCode = resolveGame(input.gameCode);
    const level = resolveStake(gameCode, input.stakeXu);
    await ensureRedis();
    await assertMinBalance(userId, level.minBalanceXu);

    return withLock(`user:${userId}`, async () => {
      await assertNotSeatedElsewhere(userId);
      return withLock(`mm:${gameCode}:${level.stakeXu}`, async () => {
        const client = await ensureRedis();
        const candidates = await client.sMembers(waitingKey(gameCode, level.stakeXu));
        const rooms: PvpRoom[] = [];
        for (const roomId of candidates) {
          const room = await readRoom(roomId);
          if (
            room &&
            room.status === "waiting" &&
            room.players.length < room.maxPlayers &&
            room.gameCode === gameCode &&
            room.stakeXu === level.stakeXu
          ) {
            rooms.push(room);
          }
        }
        rooms.sort((a, b) => {
          if (b.players.length !== a.players.length) return b.players.length - a.players.length;
          return a.createdAt - b.createdAt;
        });
        for (const candidate of rooms) {
          try {
            return await joinExisting(userId, candidate.id);
          } catch (error) {
            if (error instanceof RoomError && (error.code === "ROOM_FULL" || error.code === "ROOM_NOT_FOUND")) {
              continue;
            }
            throw error;
          }
        }
        return createRoomUnlocked({ userId, gameCode, stakeXu: level.stakeXu });
      });
    });
  }

  async function leaveRoom(input: JoinRoomInput): Promise<PvpRoom | null> {
    const userId = requireId(input.userId, "userId");
    const roomId = requireId(input.roomId, "roomId");
    await ensureRedis();
    return withLock(`user:${userId}`, () =>
      withLock(`room:${roomId}`, async () => {
        const room = await readRoom(roomId);
        if (!room) {
          const client = await ensureRedis();
          const seated = await client.get(seatKey(userId));
          if (seated === roomId) await client.del(seatKey(userId));
          throw new RoomError("ROOM_NOT_FOUND", "Table not found", 404);
        }
        const before = room.players.length;
        room.players = room.players.filter((player) => player.userId !== userId);
        if (room.players.length === before) {
          throw new RoomError("NOT_SEATED", "Player is not seated at this table", 409);
        }
        const client = await ensureRedis();
        const seated = await client.get(seatKey(userId));
        if (seated === roomId) await client.del(seatKey(userId));
        room.lastActivityAt = now();
        if (room.players.length === 0) {
          room.status = "waiting";
        } else if (room.hostUserId === userId) {
          room.hostUserId = room.players[0].userId;
        }
        await writeRoom(room);
        await publishRoom(room.id, {
          event: "room.left",
          roomId: room.id,
          userId,
          players: room.players.length
        });
        return room;
      })
    );
  }

  async function heartbeat(input: JoinRoomInput): Promise<PvpRoom> {
    const userId = requireId(input.userId, "userId");
    const roomId = requireId(input.roomId, "roomId");
    await ensureRedis();
    return withLock(`room:${roomId}`, async () => {
      const room = await readRoom(roomId);
      if (!room) throw new RoomError("ROOM_NOT_FOUND", "Table not found", 404);
      const player = room.players.find((entry) => entry.userId === userId);
      if (!player) throw new RoomError("NOT_SEATED", "Player is not seated at this table", 409);
      const timestamp = now();
      player.lastSeenAt = timestamp;
      room.lastActivityAt = timestamp;
      await writeRoom(room);
      return room;
    });
  }

  async function getRoom(roomId: string): Promise<PvpRoom> {
    await ensureRedis();
    const room = await readRoom(requireId(roomId, "roomId"));
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "Table not found", 404);
    return room;
  }

  async function listRooms(filter: { gameCode?: string; stakeXu?: number } = {}): Promise<PvpRoom[]> {
    await ensureRedis();
    const client = await ensureRedis();
    const ids = await client.sMembers(allKey());
    const rooms: PvpRoom[] = [];
    for (const id of ids) {
      const room = await readRoom(id);
      if (!room) continue;
      if (filter.gameCode && room.gameCode !== filter.gameCode) continue;
      if (filter.stakeXu !== undefined && room.stakeXu !== filter.stakeXu) continue;
      rooms.push(room);
    }
    return rooms.sort((a, b) => a.createdAt - b.createdAt);
  }

  async function listStakes(gameCode: string): Promise<readonly StakeLevel[]> {
    return listStakeLevels(resolveGame(gameCode));
  }

  async function sweepZombies(at = now()): Promise<SweepResult> {
    await ensureRedis();
    const client = await ensureRedis();
    const ids = await client.sMembers(allKey());
    const removed: string[] = [];

    for (const roomId of ids) {
      await withLock(`room:${roomId}`, async () => {
        const room = await readRoom(roomId);
        if (!room) {
          await client.sRem(allKey(), roomId);
          removed.push(roomId);
          return;
        }
        const empty = room.players.length === 0;
        const idleFor = at - room.lastActivityAt;
        const zombie = empty ? idleFor >= emptyTtlMs : idleFor >= idleTtlMs;
        if (!zombie && room.status !== "closed") return;
        await deleteRoom(room);
        removed.push(room.id);
        await publishRoom(room.id, { event: "room.closed", roomId: room.id, reason: "zombie" });
      });
    }

    return { removed };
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
    createRoom,
    joinRoom,
    quickJoin,
    leaveRoom,
    heartbeat,
    getRoom,
    listRooms,
    listStakes,
    sweepZombies,
    close
  };
}

export type RoomManager = ReturnType<typeof createRoomManager>;

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
