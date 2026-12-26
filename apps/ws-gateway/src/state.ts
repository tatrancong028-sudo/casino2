import { createClient, type RedisClientType } from "redis";
import { redisUrl } from "./pubsub.js";

export const TABLE_STATE_PREFIX = "ws:table-state:";
export const USER_ROOMS_PREFIX = "ws:user-rooms:";
export const USER_ROOMS_TTL_SECONDS = 600;

export type TableSnapshot = {
  roomId: string;
  state: unknown;
  revision: number;
  updatedAt: number;
};

export type RoomStateStore = {
  setRoomState: (roomId: string, state: unknown) => Promise<TableSnapshot>;
  getRoomState: (roomId: string) => Promise<TableSnapshot | undefined>;
  addUserRoom: (userId: string, roomId: string) => Promise<void>;
  removeUserRoom: (userId: string, roomId: string) => Promise<void>;
  listUserRooms: (userId: string) => Promise<string[]>;
  close: () => Promise<void>;
  isReady: () => boolean;
};

export function tableStateKey(roomId: string): string {
  return `${TABLE_STATE_PREFIX}${roomId}`;
}

export function userRoomsKey(userId: string): string {
  return `${USER_ROOMS_PREFIX}${userId}`;
}

function requireId(value: string, field: string): string {
  const id = value.trim();
  if (!id) throw new Error(`${field} is required`);
  return id;
}

function parseSnapshot(roomId: string, raw: string | null): TableSnapshot | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<TableSnapshot>;
    if (typeof parsed.revision !== "number" || typeof parsed.updatedAt !== "number") return undefined;
    return {
      roomId,
      state: parsed.state ?? null,
      revision: parsed.revision,
      updatedAt: parsed.updatedAt
    };
  } catch {
    return undefined;
  }
}

export async function createRoomStateStore(options: { url?: string } = {}): Promise<RoomStateStore> {
  const client = createClient({ url: options.url ?? redisUrl() }) as RedisClientType;
  let ready = false;

  client.on("error", (error) => {
    console.error("ws-gateway redis state error", error);
  });

  await client.connect();
  ready = true;

  async function touchUserRooms(userId: string) {
    await client.expire(userRoomsKey(userId), USER_ROOMS_TTL_SECONDS);
  }

  return {
    async setRoomState(roomId, state) {
      const id = requireId(roomId, "roomId");
      const previous = parseSnapshot(id, await client.get(tableStateKey(id)));
      const snapshot: TableSnapshot = {
        roomId: id,
        state,
        revision: (previous?.revision ?? 0) + 1,
        updatedAt: Date.now()
      };
      await client.set(tableStateKey(id), JSON.stringify(snapshot));
      return snapshot;
    },
    async getRoomState(roomId) {
      const id = requireId(roomId, "roomId");
      return parseSnapshot(id, await client.get(tableStateKey(id)));
    },
    async addUserRoom(userId, roomId) {
      const user = requireId(userId, "userId");
      const room = requireId(roomId, "roomId");
      await client.sAdd(userRoomsKey(user), room);
      await touchUserRooms(user);
    },
    async removeUserRoom(userId, roomId) {
      const user = requireId(userId, "userId");
      const room = requireId(roomId, "roomId");
      await client.sRem(userRoomsKey(user), room);
      const remaining = await client.sCard(userRoomsKey(user));
      if (remaining > 0) await touchUserRooms(user);
    },
    async listUserRooms(userId) {
      const user = requireId(userId, "userId");
      const rooms = await client.sMembers(userRoomsKey(user));
      if (rooms.length > 0) await touchUserRooms(user);
      return rooms.sort();
    },
    isReady: () => ready && client.isOpen,
    close: async () => {
      ready = false;
      if (!client.isOpen) return;
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }
  };
}
