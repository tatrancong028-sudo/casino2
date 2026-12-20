import { createClient, type RedisClientType } from "redis";

export const USER_CHANNEL_PREFIX = "ws:user:";
export const TABLE_CHANNEL_PREFIX = "ws:table:";
export const SERVER_CHANNEL = "ws:server";
export const LOBBY_CHANNEL = "ws:lobby";

export type FanoutTarget = "user" | "room" | "server" | "lobby";

export type FanoutMessage = {
  target: FanoutTarget;
  userId?: string;
  roomId?: string;
  payload: unknown;
  publishedAt: number;
  originInstanceId: string;
};

export type FanoutHandler = (channel: string, message: FanoutMessage) => void;

export type RedisBus = {
  instanceId: string;
  publishUser: (userId: string, payload: unknown) => Promise<number>;
  publishRoom: (roomId: string, payload: unknown) => Promise<number>;
  publishServer: (payload: unknown) => Promise<number>;
  publishLobby: (payload: unknown) => Promise<number>;
  close: () => Promise<void>;
  isReady: () => boolean;
};

export function redisUrl(fallback = "redis://localhost:6379"): string {
  return process.env.REDIS_URL ?? fallback;
}

export function userChannel(userId: string): string {
  return `${USER_CHANNEL_PREFIX}${userId}`;
}

export function tableChannel(roomId: string): string {
  return `${TABLE_CHANNEL_PREFIX}${roomId}`;
}

export function parseFanoutMessage(raw: string): FanoutMessage | undefined {
  try {
    const parsed = JSON.parse(raw) as Partial<FanoutMessage>;
    if (
      parsed.target !== "user" &&
      parsed.target !== "room" &&
      parsed.target !== "server" &&
      parsed.target !== "lobby"
    ) {
      return undefined;
    }
    return {
      target: parsed.target,
      userId: typeof parsed.userId === "string" ? parsed.userId : undefined,
      roomId: typeof parsed.roomId === "string" ? parsed.roomId : undefined,
      payload: parsed.payload,
      publishedAt: typeof parsed.publishedAt === "number" ? parsed.publishedAt : Date.now(),
      originInstanceId: typeof parsed.originInstanceId === "string" ? parsed.originInstanceId : ""
    };
  } catch {
    return undefined;
  }
}

function requireId(value: string, field: string): string {
  const id = value.trim();
  if (!id) throw new Error(`${field} is required`);
  return id;
}

export async function createRedisBus(options: {
  url?: string;
  instanceId: string;
  onMessage: FanoutHandler;
}): Promise<RedisBus> {
  const url = options.url ?? redisUrl();
  const publisher = createClient({ url }) as RedisClientType;
  const subscriber = publisher.duplicate() as RedisClientType;
  let ready = false;

  publisher.on("error", (error) => {
    console.error("ws-gateway redis publisher error", error);
  });
  subscriber.on("error", (error) => {
    console.error("ws-gateway redis subscriber error", error);
  });

  await publisher.connect();
  await subscriber.connect();

  const deliver = (raw: string, channel: string) => {
    const message = parseFanoutMessage(raw);
    if (!message) return;
    options.onMessage(channel, message);
  };

  await subscriber.subscribe([SERVER_CHANNEL, LOBBY_CHANNEL], deliver);
  await subscriber.pSubscribe([`${USER_CHANNEL_PREFIX}*`, `${TABLE_CHANNEL_PREFIX}*`], deliver);
  ready = true;

  async function publish(channel: string, message: FanoutMessage): Promise<number> {
    return publisher.publish(channel, JSON.stringify(message));
  }

  function envelope(target: FanoutTarget, payload: unknown, extra: Partial<FanoutMessage> = {}): FanoutMessage {
    return {
      target,
      payload,
      publishedAt: Date.now(),
      originInstanceId: options.instanceId,
      ...extra
    };
  }

  return {
    instanceId: options.instanceId,
    publishUser: (userId, payload) => {
      const id = requireId(userId, "userId");
      return publish(userChannel(id), envelope("user", payload, { userId: id }));
    },
    publishRoom: (roomId, payload) => {
      const id = requireId(roomId, "roomId");
      return publish(tableChannel(id), envelope("room", payload, { roomId: id }));
    },
    publishServer: (payload) => publish(SERVER_CHANNEL, envelope("server", payload)),
    publishLobby: (payload) => publish(LOBBY_CHANNEL, envelope("lobby", payload)),
    isReady: () => ready && publisher.isOpen && subscriber.isOpen,
    close: async () => {
      ready = false;
      const closing = [subscriber, publisher].map(async (client) => {
        if (!client.isOpen) return;
        try {
          await client.quit();
        } catch {
          client.disconnect();
        }
      });
      await Promise.all(closing);
    }
  };
}
