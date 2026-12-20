import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { authenticateAccessToken, AuthError } from "@casino/account";
import {
  CLIENT_EVENTS,
  WS_ERROR_CODES,
  WS_EVENTS,
  createEnvelope,
  createPool,
  isHeartbeatMessage,
  parseEnvelope,
  type DbPool,
  type WsErrorCode,
  type WsErrorPayload
} from "@casino/shared";
import { WebSocketServer, type WebSocket } from "ws";
import { extractAccessToken } from "./auth.js";
import { getHealth } from "./index.js";
import {
  createRedisBus,
  LOBBY_CHANNEL,
  SERVER_CHANNEL,
  TABLE_CHANNEL_PREFIX,
  USER_CHANNEL_PREFIX,
  type FanoutMessage,
  type RedisBus
} from "./pubsub.js";
import { createRoomStateStore, type RoomStateStore, type TableSnapshot } from "./state.js";

export const HEARTBEAT_TIMEOUT_MS = 10_000;
export const HEARTBEAT_INTERVAL_MS = 3_000;
export const SHUTDOWN_GRACE_MS = 5_000;

export type TrackedConnection = {
  id: string;
  userId: string;
  sessionId: string;
  connectedAt: number;
  lastPongAt: number;
  rooms: string[];
};

export type WsGatewayOptions = {
  pool?: DbPool;
  redisUrl?: string;
  heartbeatTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  shutdownGraceMs?: number;
};

type LiveConnection = TrackedConnection & {
  socket: WebSocket;
  roomSet: Set<string>;
  nextSeq: number;
};

function envMs(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function rejectUpgrade(socket: Duplex, status: number, error: string, message: string) {
  const body = JSON.stringify({ error, message });
  const reason =
    status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : status === 503 ? "Service Unavailable" : "Bad Request";
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: application/json\r\n" +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      "\r\n" +
      body
  );
  socket.destroy();
}

function roomIdFromPayload(payload: unknown): string | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as { roomId?: unknown; tableId?: unknown };
  const raw = record.roomId ?? record.tableId;
  if (typeof raw !== "string") return undefined;
  const id = raw.trim();
  return id || undefined;
}

function isClientEvent(event: string): event is (typeof CLIENT_EVENTS)[number] {
  return (CLIENT_EVENTS as readonly string[]).includes(event);
}

export function createWsGateway(options: WsGatewayOptions = {}) {
  const pool = options.pool ?? createPool();
  const ownsPool = options.pool === undefined;
  const heartbeatTimeoutMs =
    options.heartbeatTimeoutMs ?? envMs("WS_HEARTBEAT_TIMEOUT_MS", HEARTBEAT_TIMEOUT_MS);
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? envMs("WS_HEARTBEAT_INTERVAL_MS", HEARTBEAT_INTERVAL_MS);
  const shutdownGraceMs = options.shutdownGraceMs ?? envMs("WS_SHUTDOWN_GRACE_MS", SHUTDOWN_GRACE_MS);
  const instanceId = randomUUID();

  const connections = new Map<string, LiveConnection>();
  const byUser = new Map<string, Set<string>>();
  const byRoom = new Map<string, Set<string>>();
  const wss = new WebSocketServer({ noServer: true });
  let accepting = true;
  let heartbeatTimer: NodeJS.Timeout | undefined;
  let lastHeartbeatAt = 0;
  let sweeping = false;
  let bus: RedisBus | undefined;
  let busStarting: Promise<RedisBus> | undefined;
  let store: RoomStateStore | undefined;
  let storeStarting: Promise<RoomStateStore> | undefined;

  const httpServer: HttpServer = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/health" || req.url?.startsWith("/health?"))) {
      res.writeHead(accepting ? 200 : 503, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ...getHealth(),
          accepting,
          connections: connections.size,
          heartbeatTimeoutMs,
          instanceId,
          redis: bus?.isReady() ?? false
        })
      );
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "NOT_FOUND" }));
  });

  function snapshot(): TrackedConnection[] {
    return [...connections.values()].map(({ id, userId, sessionId, connectedAt, lastPongAt, rooms }) => ({
      id,
      userId,
      sessionId,
      connectedAt,
      lastPongAt,
      rooms
    }));
  }

  function addIndex(map: Map<string, Set<string>>, key: string, connectionId: string) {
    const set = map.get(key) ?? new Set<string>();
    set.add(connectionId);
    map.set(key, set);
  }

  function removeIndex(map: Map<string, Set<string>>, key: string, connectionId: string) {
    const set = map.get(key);
    if (!set) return;
    set.delete(connectionId);
    if (set.size === 0) map.delete(key);
  }

  function sendJson(connection: LiveConnection, body: unknown) {
    if (connection.socket.readyState === connection.socket.OPEN) {
      connection.socket.send(JSON.stringify(body));
    }
  }

  function sendEnvelope(connection: LiveConnection, event: string, payload: unknown) {
    const envelope = createEnvelope(event, payload, connection.nextSeq);
    connection.nextSeq += 1;
    sendJson(connection, envelope);
    return envelope;
  }

  function sendError(
    connection: LiveConnection,
    code: WsErrorCode,
    message: string,
    field?: string
  ) {
    const payload: WsErrorPayload = field ? { code, message, field } : { code, message };
    sendEnvelope(connection, WS_EVENTS.ERROR, payload);
  }

  function deliverLocal(targets: Iterable<string>, message: FanoutMessage) {
    for (const connectionId of targets) {
      const connection = connections.get(connectionId);
      if (!connection) continue;
      sendEnvelope(connection, WS_EVENTS.MESSAGE, {
        target: message.target,
        userId: message.userId,
        roomId: message.roomId,
        payload: message.payload,
        publishedAt: message.publishedAt
      });
    }
  }

  function handleFanout(channel: string, message: FanoutMessage) {
    if (channel === SERVER_CHANNEL || channel === LOBBY_CHANNEL || message.target === "server" || message.target === "lobby") {
      deliverLocal(connections.keys(), message);
      return;
    }
    if (channel.startsWith(USER_CHANNEL_PREFIX) || message.target === "user") {
      const userId = message.userId ?? channel.slice(USER_CHANNEL_PREFIX.length);
      deliverLocal(byUser.get(userId) ?? [], message);
      return;
    }
    if (channel.startsWith(TABLE_CHANNEL_PREFIX) || message.target === "room") {
      const roomId = message.roomId ?? channel.slice(TABLE_CHANNEL_PREFIX.length);
      deliverLocal(byRoom.get(roomId) ?? [], message);
    }
  }

  async function ensureBus() {
    if (bus) return bus;
    if (!busStarting) {
      busStarting = createRedisBus({
        url: options.redisUrl,
        instanceId,
        onMessage: handleFanout
      }).then((created) => {
        bus = created;
        return created;
      });
    }
    return busStarting;
  }

  async function ensureStore() {
    if (store) return store;
    if (!storeStarting) {
      storeStarting = createRoomStateStore({ url: options.redisUrl }).then((created) => {
        store = created;
        return created;
      });
    }
    return storeStarting;
  }

  async function readRoomSnapshot(roomId: string): Promise<TableSnapshot | undefined> {
    try {
      const rooms = await ensureStore();
      return await rooms.getRoomState(roomId);
    } catch {
      return undefined;
    }
  }

  async function sendHydrated(connection: LiveConnection, roomId: string) {
    const snapshot = await readRoomSnapshot(roomId);
    sendEnvelope(connection, WS_EVENTS.HYDRATED, {
      roomId,
      state: snapshot?.state ?? null,
      revision: snapshot?.revision ?? 0,
      updatedAt: snapshot?.updatedAt ?? null
    });
  }

  function clientTimeFromPayload(payload: unknown): number | undefined {
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
    const value = (payload as { client_time?: unknown }).client_time;
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    return value;
  }

  async function joinRoom(connection: LiveConnection, roomId: string) {
    if (!connection.roomSet.has(roomId)) {
      connection.roomSet.add(roomId);
      connection.rooms = [...connection.roomSet];
      addIndex(byRoom, roomId, connection.id);
    }
    try {
      const rooms = await ensureStore();
      await rooms.addUserRoom(connection.userId, roomId);
    } catch {
      // Membership persistence is best-effort; the live socket still joins.
    }
    sendEnvelope(connection, WS_EVENTS.JOINED, { roomId });
    await sendHydrated(connection, roomId);
  }

  async function leaveRoom(connection: LiveConnection, roomId: string) {
    if (!connection.roomSet.has(roomId)) return;
    connection.roomSet.delete(roomId);
    connection.rooms = [...connection.roomSet];
    removeIndex(byRoom, roomId, connection.id);
    try {
      const rooms = await ensureStore();
      await rooms.removeUserRoom(connection.userId, roomId);
    } catch {
      // Leaving the live socket still succeeds if Redis is unavailable.
    }
    sendEnvelope(connection, WS_EVENTS.LEFT, { roomId });
  }

  function forget(connection: LiveConnection) {
    if (!connections.has(connection.id)) return;
    connections.delete(connection.id);
    removeIndex(byUser, connection.userId, connection.id);
    for (const roomId of connection.roomSet) {
      removeIndex(byRoom, roomId, connection.id);
    }
    connection.roomSet.clear();
    connection.rooms = [];
  }

  function drop(connection: LiveConnection, code: number, reason: string) {
    if (!connections.has(connection.id)) return;
    forget(connection);
    if (connection.socket.readyState === connection.socket.OPEN) {
      connection.socket.close(code, reason);
    } else if (connection.socket.readyState !== connection.socket.CLOSED) {
      connection.socket.terminate();
    }
  }

  function attach(socket: WebSocket, userId: string, sessionId: string) {
    const now = Date.now();
    const connection: LiveConnection = {
      id: randomUUID(),
      userId,
      sessionId,
      connectedAt: now,
      lastPongAt: now,
      rooms: [],
      roomSet: new Set<string>(),
      socket,
      nextSeq: 1
    };
    connections.set(connection.id, connection);
    addIndex(byUser, userId, connection.id);

    socket.on("pong", () => {
      connection.lastPongAt = Date.now();
    });
    socket.on("message", (data) => {
      void (async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(data)) as unknown;
        } catch {
          sendError(connection, WS_ERROR_CODES.INVALID_JSON, "Message is not valid JSON");
          return;
        }

        if (isHeartbeatMessage(parsed)) {
          if (parsed.type === "pong") connection.lastPongAt = Date.now();
          if (parsed.type === "ping" && socket.readyState === socket.OPEN) {
            socket.send(JSON.stringify({ type: "pong", serverTime: Date.now() }));
          }
          return;
        }

        const result = parseEnvelope(parsed);
        if (!result.ok) {
          sendError(connection, result.code, result.message, result.field);
          return;
        }

        const { event, payload } = result.envelope;
        if (!isClientEvent(event)) {
          sendError(connection, WS_ERROR_CODES.UNKNOWN_EVENT, `Unknown event: ${event}`);
          return;
        }

        if (event === WS_EVENTS.TIME_SYNC) {
          const clientTime = clientTimeFromPayload(payload);
          if (clientTime === undefined) {
            sendError(connection, WS_ERROR_CODES.INVALID_PAYLOAD, "client_time is required", "payload");
            return;
          }
          sendEnvelope(connection, WS_EVENTS.TIME_SYNCED, {
            client_time: clientTime,
            server_recv_time: Date.now()
          });
          return;
        }

        const roomId = roomIdFromPayload(payload);
        if (!roomId) {
          sendError(connection, WS_ERROR_CODES.INVALID_PAYLOAD, "roomId or tableId is required", "payload");
          return;
        }
        if (event === WS_EVENTS.JOIN) {
          await joinRoom(connection, roomId);
          return;
        }
        if (event === WS_EVENTS.LEAVE) {
          await leaveRoom(connection, roomId);
          return;
        }
        if (event === WS_EVENTS.HYDRATE) {
          if (!connection.roomSet.has(roomId)) {
            sendError(connection, WS_ERROR_CODES.INVALID_PAYLOAD, "join the table before hydrate", "payload");
            return;
          }
          await sendHydrated(connection, roomId);
        }
      })();
    });
    socket.on("close", () => {
      forget(connection);
    });
    socket.on("error", () => {
      forget(connection);
    });

    void (async () => {
      let rooms: string[] = [];
      try {
        const roomStore = await ensureStore();
        rooms = await roomStore.listUserRooms(userId);
      } catch {
        rooms = [];
      }
      sendEnvelope(connection, WS_EVENTS.CONNECTED, {
        connectionId: connection.id,
        userId,
        heartbeatTimeoutMs,
        rooms
      });
    })();
  }

  async function authenticate(req: IncomingMessage) {
    return authenticateAccessToken(pool, extractAccessToken(req));
  }

  httpServer.on("upgrade", (req, socket, head) => {
    void (async () => {
      if (!accepting) {
        rejectUpgrade(socket, 503, "SHUTTING_DOWN", "WebSocket gateway is shutting down");
        return;
      }
      try {
        const claims = await authenticate(req);
        if (!accepting) {
          rejectUpgrade(socket, 503, "SHUTTING_DOWN", "WebSocket gateway is shutting down");
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          attach(ws, claims.sub, claims.sid);
        });
      } catch (error) {
        if (error instanceof AuthError) {
          rejectUpgrade(socket, error.status, error.code, error.message);
          return;
        }
        rejectUpgrade(socket, 401, "INVALID_TOKEN", "Access token is invalid");
      }
    })();
  });

  async function sweepHeartbeat() {
    if (sweeping || !accepting) return;
    sweeping = true;
    try {
      await sweepHeartbeatOnce();
    } finally {
      sweeping = false;
    }
  }

  async function sweepHeartbeatOnce() {
    const now = Date.now();
    const shouldPing = now - lastHeartbeatAt >= heartbeatIntervalMs;
    if (shouldPing) lastHeartbeatAt = now;

    for (const connection of [...connections.values()]) {
      if (now - connection.lastPongAt > heartbeatTimeoutMs) {
        drop(connection, 4000, "heartbeat timeout");
        continue;
      }

      try {
        const live = await pool.query(
          `SELECT s.revoked_at, s.expires_at, u.status
           FROM casino.sessions s
           JOIN casino.users u ON u.id = s.user_id
           WHERE s.id = $1 AND s.user_id = $2`,
          [connection.sessionId, connection.userId]
        );
        const row = live.rows[0] as
          | { revoked_at: Date | null; expires_at: Date; status: string }
          | undefined;
        if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now() || row.status !== "active") {
          drop(connection, 4001, "session revoked");
          continue;
        }
      } catch {
        drop(connection, 1011, "session check failed");
        continue;
      }

      if (shouldPing && connection.socket.readyState === connection.socket.OPEN) {
        connection.socket.ping();
      }
    }
  }

  function startHeartbeat() {
    if (heartbeatTimer) return;
    lastHeartbeatAt = 0;
    const tickMs = Math.max(50, Math.min(1000, Math.floor(heartbeatTimeoutMs / 2), heartbeatIntervalMs));
    heartbeatTimer = setInterval(() => {
      void sweepHeartbeat();
    }, tickMs);
  }

  async function listen(port = Number(process.env.WS_PORT ?? 3001), host = "0.0.0.0") {
    await ensureBus();
    await ensureStore();
    startHeartbeat();
    await new Promise<void>((resolve) => {
      httpServer.listen(port, host, () => resolve());
    });
    return httpServer.address();
  }

  async function closeBus() {
    const current = bus;
    bus = undefined;
    busStarting = undefined;
    if (current) await current.close();
  }

  async function closeStore() {
    const current = store;
    store = undefined;
    storeStarting = undefined;
    if (current) await current.close();
  }

  async function shutdown() {
    if (!accepting && !heartbeatTimer && connections.size === 0 && !httpServer.listening) {
      await closeBus();
      await closeStore();
      if (ownsPool) await pool.end();
      return;
    }
    accepting = false;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }

    const closing = [...connections.values()].map(
      (connection) =>
        new Promise<void>((resolve) => {
          const finish = () => {
            forget(connection);
            resolve();
          };
          if (connection.socket.readyState === connection.socket.CLOSED) {
            finish();
            return;
          }
          connection.socket.once("close", finish);
          try {
            connection.socket.close(1001, "server shutting down");
          } catch {
            connection.socket.terminate();
          }
        })
    );

    await Promise.race([
      Promise.all(closing),
      new Promise<void>((resolve) => {
        setTimeout(resolve, shutdownGraceMs);
      })
    ]);

    for (const connection of [...connections.values()]) {
      connection.socket.terminate();
      forget(connection);
    }

    await new Promise<void>((resolve, reject) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close((error) => (error ? reject(error) : resolve()));
      httpServer.closeAllConnections();
    });
    wss.close();
    await closeBus();
    await closeStore();
    if (ownsPool) await pool.end();
  }

  async function setRoomState(roomId: string, state: unknown) {
    const rooms = await ensureStore();
    return rooms.setRoomState(roomId, state);
  }

  async function getRoomState(roomId: string) {
    const rooms = await ensureStore();
    return rooms.getRoomState(roomId);
  }

  async function publishUser(userId: string, payload: unknown) {
    const redis = await ensureBus();
    return redis.publishUser(userId, payload);
  }

  async function publishRoom(roomId: string, payload: unknown) {
    const redis = await ensureBus();
    return redis.publishRoom(roomId, payload);
  }

  async function publishServer(payload: unknown) {
    const redis = await ensureBus();
    return redis.publishServer(payload);
  }

  async function publishLobby(payload: unknown) {
    const redis = await ensureBus();
    return redis.publishLobby(payload);
  }

  return {
    httpServer,
    listen,
    shutdown,
    connectionCount: () => connections.size,
    connections: snapshot,
    heartbeatTimeoutMs,
    isAccepting: () => accepting,
    instanceId,
    publishUser,
    publishRoom,
    publishServer,
    publishLobby,
    setRoomState,
    getRoomState
  };
}
