import { randomUUID } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { SessionTransition } from "./session-fsm.js";
import type { TaiXiuTableSnapshot } from "./tai-xiu-bets.js";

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

export type TaiXiuSnapshotPayload = {
  type: "tai-xiu.snapshot";
  table: TaiXiuTableSnapshot;
};

export type TaiXiuSnapshotFanout = {
  target: "room";
  roomId: string;
  payload: TaiXiuSnapshotPayload;
  publishedAt: number;
  originInstanceId: string;
};

export type SessionBroadcaster = {
  instanceId: string;
  publish: (transition: SessionTransition) => Promise<number>;
  publishTaiXiuSnapshot: (snapshot: TaiXiuTableSnapshot) => Promise<number>;
  close: () => Promise<void>;
};

export function tableChannel(tableId: string): string {
  return `${TABLE_CHANNEL_PREFIX}${tableId}`;
}

export function redisUrl(fallback = "redis://localhost:6379"): string {
  return process.env.REDIS_URL ?? fallback;
}

/** Publish only the public Tài Xỉu snapshot. Never send the live FSM instance. */
export function taiXiuSnapshotFanout(
  snapshot: TaiXiuTableSnapshot,
  instanceId: string,
  publishedAt = Date.now()
): TaiXiuSnapshotFanout {
  return {
    target: "room",
    roomId: snapshot.tableId,
    payload: {
      type: "tai-xiu.snapshot",
      table: snapshot
    },
    publishedAt,
    originInstanceId: instanceId
  };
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
    publishTaiXiuSnapshot: async (snapshot) => {
      const message = taiXiuSnapshotFanout(snapshot, instanceId);
      return publisher.publish(tableChannel(snapshot.tableId), JSON.stringify(message));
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
