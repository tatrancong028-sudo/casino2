import { randomUUID } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { SessionTransition } from "./session-fsm.js";

/** Same table channel the WS Gateway subscribes to (CORE-T21). */
export const TABLE_CHANNEL_PREFIX = "ws:table:";

export type SessionPhasePayload = {
  type: "session.phase";
  game: SessionTransition["game"];
  sessionId: string;
  tableId: string;
  previousPhase: SessionTransition["previousPhase"];
  phase: SessionTransition["phase"];
  round: number;
  acceptsBets: boolean;
};

export type SessionPhaseFanout = {
  target: "room";
  roomId: string;
  payload: SessionPhasePayload;
  publishedAt: number;
  originInstanceId: string;
};

export type SessionBroadcaster = {
  instanceId: string;
  publish: (transition: SessionTransition) => Promise<number>;
  close: () => Promise<void>;
};

export function tableChannel(tableId: string): string {
  return `${TABLE_CHANNEL_PREFIX}${tableId}`;
}

export function redisUrl(fallback = "redis://localhost:6379"): string {
  return process.env.REDIS_URL ?? fallback;
}

export function sessionPhaseFanout(
  transition: SessionTransition,
  instanceId: string,
  publishedAt = Date.now()
): SessionPhaseFanout {
  return {
    target: "room",
    roomId: transition.tableId,
    payload: {
      type: "session.phase",
      game: transition.game,
      sessionId: transition.sessionId,
      tableId: transition.tableId,
      previousPhase: transition.previousPhase,
      phase: transition.phase,
      round: transition.round,
      acceptsBets: transition.acceptsBets
    },
    publishedAt,
    originInstanceId: instanceId
  };
}

export async function createSessionBroadcaster(options: {
  url?: string;
  instanceId?: string;
} = {}): Promise<SessionBroadcaster> {
  const publisher = createClient({ url: options.url ?? redisUrl() }) as RedisClientType;
  publisher.on("error", (error) => {
    console.error("game-workers redis publisher error", error);
  });
  await publisher.connect();
  const instanceId = options.instanceId ?? randomUUID();

  return {
    instanceId,
    publish: async (transition) => {
      const message = sessionPhaseFanout(transition, instanceId);
      return publisher.publish(tableChannel(transition.tableId), JSON.stringify(message));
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
