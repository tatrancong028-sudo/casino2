import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { authenticateAccessToken, AuthError } from "@casino/account";
import {
  BauCuaBetError,
  XocDiaBetError,
  bindXocDiaLedger,
  doubleXocDiaBets,
  getBauCuaLiveTables,
  getOrCreateXocDiaTable,
  memoryBauCuaTables,
  placeXocDiaBet,
  rebetXocDia,
  serializePublicXocDiaSnapshot,
  type BauCuaTableRegistry,
  type BauCuaTables
} from "@casino/game-workers";
import { LedgerError } from "@casino/ledger";
import { createPool, type DbPool } from "@casino/shared";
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
  bauCua?: BauCuaTableRegistry | BauCuaTables;
};

function isBauCuaTables(value: BauCuaTableRegistry | BauCuaTables): value is BauCuaTables {
  return typeof (value as BauCuaTables).publicBoard === "function";
}

type LiveConnection = TrackedConnection & {
  socket: WebSocket;
  roomSet: Set<string>;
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

function roomIdFromMessage(parsed: { roomId?: unknown; tableId?: unknown }): string | undefined {
  const raw = parsed.roomId ?? parsed.tableId;
  if (typeof raw !== "string") return undefined;
  const id = raw.trim();
  return id || undefined;
}

export function createWsGateway(options: WsGatewayOptions = {}) {
  const pool = options.pool ?? createPool();
  const ownsPool = options.pool === undefined;
  bindXocDiaLedger(pool);
  const injected = options.bauCua;
  const bauCuaTables = async (): Promise<BauCuaTables> => {
    if (!injected) return getBauCuaLiveTables(pool);
    return isBauCuaTables(injected) ? injected : memoryBauCuaTables(injected);
  };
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

  function deliverLocal(targets: Iterable<string>, message: FanoutMessage) {
    for (const connectionId of targets) {
      const connection = connections.get(connectionId);
      if (!connection) continue;
      sendJson(connection, {
        type: "message",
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

  function joinRoom(connection: LiveConnection, roomId: string) {
    if (connection.roomSet.has(roomId)) return;
    connection.roomSet.add(roomId);
    connection.rooms = [...connection.roomSet];
    addIndex(byRoom, roomId, connection.id);
    sendJson(connection, { type: "joined", roomId });
  }

  function leaveRoom(connection: LiveConnection, roomId: string) {
    if (!connection.roomSet.has(roomId)) return;
    connection.roomSet.delete(roomId);
    connection.rooms = [...connection.roomSet];
    removeIndex(byRoom, roomId, connection.id);
    sendJson(connection, { type: "left", roomId });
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

  async function handleBauCuaMessage(
    connection: LiveConnection,
    parsed: {
      type?: string;
      roomId?: unknown;
      tableId?: unknown;
      spots?: unknown;
      idempotencyKey?: unknown;
    }
  ) {
    const tableId = roomIdFromMessage(parsed);
    if (!tableId) {
      sendJson(connection, { type: "error", error: "TABLE_REQUIRED", message: "tableId is required" });
      return;
    }

    try {
      const bauCua = await bauCuaTables();
      joinRoom(connection, tableId);

      if (parsed.type === "bau-cua.board") {
        sendJson(connection, { type: "bau-cua.board", board: await bauCua.publicBoard(tableId) });
        return;
      }

      const result =
        parsed.type === "bau-cua.rebet"
          ? await bauCua.rebet(tableId, {
              userId: connection.userId,
              idempotencyKey: parsed.idempotencyKey
            })
          : await bauCua.placeBets(tableId, {
              userId: connection.userId,
              spots: parsed.spots,
              idempotencyKey: parsed.idempotencyKey
            });

      sendJson(connection, {
        type: parsed.type === "bau-cua.rebet" ? "bau-cua.rebet.ok" : "bau-cua.bet.ok",
        result
      });
    } catch (error) {
      if (error instanceof BauCuaBetError) {
        sendJson(connection, { type: "error", error: error.code, message: error.message });
        return;
      }
      sendJson(connection, {
        type: "error",
        error: "INTERNAL",
        message: error instanceof Error ? error.message : "error"
      });
    }
  }

  async function handleXocDiaMessage(connection: LiveConnection, parsed: Record<string, unknown>) {
    const tableId = roomIdFromMessage(parsed);
    if (!tableId) {
      sendJson(connection, {
        type: "xoc-dia.error",
        error: "TABLE_NOT_FOUND",
        message: "tableId is required"
      });
      return;
    }
    joinRoom(connection, tableId);
    getOrCreateXocDiaTable({ tableId });
    try {
      if (parsed.type === "xoc-dia.snapshot") {
        sendJson(connection, {
          type: "xoc-dia.snapshot",
          snapshot: JSON.parse(serializePublicXocDiaSnapshot(tableId))
        });
        return;
      }
      if (parsed.type === "xoc-dia.bet") {
        const result = await placeXocDiaBet(tableId, {
          userId: connection.userId,
          door: parsed.door,
          amount: parsed.amount,
          idempotencyKey: parsed.idempotencyKey ? String(parsed.idempotencyKey) : undefined,
          actor: connection.userId
        });
        sendJson(connection, { type: "xoc-dia.bet.accepted", ...result });
        return;
      }
      if (parsed.type === "xoc-dia.rebet") {
        const result = await rebetXocDia(tableId, {
          userId: connection.userId,
          idempotencyKey: parsed.idempotencyKey ? String(parsed.idempotencyKey) : undefined,
          actor: connection.userId
        });
        sendJson(connection, { type: "xoc-dia.rebet.result", ...result });
        return;
      }
      const result = await doubleXocDiaBets(tableId, {
        userId: connection.userId,
        idempotencyKey: parsed.idempotencyKey ? String(parsed.idempotencyKey) : undefined,
        actor: connection.userId
      });
      sendJson(connection, { type: "xoc-dia.x2.result", ...result });
    } catch (error) {
      if (error instanceof XocDiaBetError || error instanceof LedgerError || error instanceof AuthError) {
        sendJson(connection, {
          type: "xoc-dia.error",
          error: error.code,
          message: error.message
        });
        return;
      }
      sendJson(connection, {
        type: "xoc-dia.error",
        error: "INTERNAL",
        message: error instanceof Error ? error.message : "error"
      });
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
      socket
    };
    connections.set(connection.id, connection);
    addIndex(byUser, userId, connection.id);

    socket.on("pong", () => {
      connection.lastPongAt = Date.now();
    });
    socket.on("message", (data) => {
      try {
        const parsed = JSON.parse(String(data)) as {
          type?: string;
          roomId?: unknown;
          tableId?: unknown;
          spots?: unknown;
          idempotencyKey?: unknown;
        };
        if (parsed.type === "pong") connection.lastPongAt = Date.now();
        if (parsed.type === "ping" && socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ type: "pong", serverTime: Date.now() }));
        }
        if (parsed.type === "join") {
          const roomId = roomIdFromMessage(parsed);
          if (roomId) joinRoom(connection, roomId);
        }
        if (parsed.type === "leave") {
          const roomId = roomIdFromMessage(parsed);
          if (roomId) leaveRoom(connection, roomId);
        }
        if (parsed.type === "bau-cua.bet" || parsed.type === "bau-cua.rebet" || parsed.type === "bau-cua.board") {
          void handleBauCuaMessage(connection, parsed);
        }
        if (
          parsed.type === "xoc-dia.bet" ||
          parsed.type === "xoc-dia.rebet" ||
          parsed.type === "xoc-dia.x2" ||
          parsed.type === "xoc-dia.snapshot"
        ) {
          void handleXocDiaMessage(connection, parsed as Record<string, unknown>);
        }
      } catch {
        // Ignore non-JSON application frames. Envelope protocol is CORE-T22.
      }
    });
    socket.on("close", () => {
      forget(connection);
    });
    socket.on("error", () => {
      forget(connection);
    });

    socket.send(
      JSON.stringify({
        type: "connected",
        connectionId: connection.id,
        userId,
        heartbeatTimeoutMs
      })
    );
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

  async function shutdown() {
    if (!accepting && !heartbeatTimer && connections.size === 0 && !httpServer.listening) {
      await closeBus();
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
    if (ownsPool) await pool.end();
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
    publishLobby
  };
}
