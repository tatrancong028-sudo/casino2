import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { authenticateAccessToken, AuthError } from "@casino/account";
import { createPool, type DbPool } from "@casino/shared";
import { WebSocketServer, type WebSocket } from "ws";
import { extractAccessToken } from "./auth.js";
import { getHealth } from "./index.js";

export const HEARTBEAT_TIMEOUT_MS = 10_000;
export const HEARTBEAT_INTERVAL_MS = 3_000;
export const SHUTDOWN_GRACE_MS = 5_000;

export type TrackedConnection = {
  id: string;
  userId: string;
  sessionId: string;
  connectedAt: number;
  lastPongAt: number;
};

export type WsGatewayOptions = {
  pool?: DbPool;
  heartbeatTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  shutdownGraceMs?: number;
};

type LiveConnection = TrackedConnection & {
  socket: WebSocket;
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

export function createWsGateway(options: WsGatewayOptions = {}) {
  const pool = options.pool ?? createPool();
  const ownsPool = options.pool === undefined;
  const heartbeatTimeoutMs =
    options.heartbeatTimeoutMs ?? envMs("WS_HEARTBEAT_TIMEOUT_MS", HEARTBEAT_TIMEOUT_MS);
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? envMs("WS_HEARTBEAT_INTERVAL_MS", HEARTBEAT_INTERVAL_MS);
  const shutdownGraceMs = options.shutdownGraceMs ?? envMs("WS_SHUTDOWN_GRACE_MS", SHUTDOWN_GRACE_MS);

  const connections = new Map<string, LiveConnection>();
  const wss = new WebSocketServer({ noServer: true });
  let accepting = true;
  let heartbeatTimer: NodeJS.Timeout | undefined;
  let lastHeartbeatAt = 0;
  let sweeping = false;

  const httpServer: HttpServer = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/health" || req.url?.startsWith("/health?"))) {
      res.writeHead(accepting ? 200 : 503, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ...getHealth(),
          accepting,
          connections: connections.size,
          heartbeatTimeoutMs
        })
      );
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "NOT_FOUND" }));
  });

  function snapshot(): TrackedConnection[] {
    return [...connections.values()].map(({ id, userId, sessionId, connectedAt, lastPongAt }) => ({
      id,
      userId,
      sessionId,
      connectedAt,
      lastPongAt
    }));
  }

  function drop(connection: LiveConnection, code: number, reason: string) {
    if (!connections.has(connection.id)) return;
    connections.delete(connection.id);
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
      socket
    };
    connections.set(connection.id, connection);

    socket.on("pong", () => {
      connection.lastPongAt = Date.now();
    });
    socket.on("message", (data) => {
      try {
        const parsed = JSON.parse(String(data)) as { type?: string };
        if (parsed.type === "pong") connection.lastPongAt = Date.now();
        if (parsed.type === "ping" && socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ type: "pong", serverTime: Date.now() }));
        }
      } catch {
        // Ignore non-JSON application frames in this task.
      }
    });
    socket.on("close", () => {
      connections.delete(connection.id);
    });
    socket.on("error", () => {
      connections.delete(connection.id);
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
    startHeartbeat();
    await new Promise<void>((resolve) => {
      httpServer.listen(port, host, () => resolve());
    });
    return httpServer.address();
  }

  async function shutdown() {
    if (!accepting && !heartbeatTimer && connections.size === 0 && !httpServer.listening) {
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
            connections.delete(connection.id);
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
      connections.delete(connection.id);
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
    if (ownsPool) await pool.end();
  }

  return {
    httpServer,
    listen,
    shutdown,
    connectionCount: () => connections.size,
    connections: snapshot,
    heartbeatTimeoutMs,
    isAccepting: () => accepting
  };
}
