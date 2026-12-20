import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { register, revoke } from "@casino/account";
import { createPool, type DbPool } from "@casino/shared";
import WebSocket from "ws";
import { createWsGateway, HEARTBEAT_TIMEOUT_MS } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function createSession() {
  const username = unique("ws");
  return register(pool, {
    username,
    email: `${username}@example.test`,
    password: "password1"
  });
}

function listenPort(gateway: ReturnType<typeof createWsGateway>) {
  const address = gateway.httpServer.address();
  if (!address || typeof address === "string") throw new Error("gateway address missing");
  return address.port;
}

function connect(port: number, token?: string, options?: { autoPong?: boolean }) {
  const url = token ? `ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}` : `ws://127.0.0.1:${port}/`;
  return new WebSocket(url, { autoPong: options?.autoPong ?? true });
}

function waitForOpen(socket: WebSocket) {
  return new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("unexpected-response", (_req, res) => {
      reject(Object.assign(new Error(`upgrade ${res.statusCode}`), { statusCode: res.statusCode }));
    });
    socket.once("error", (error) => reject(error));
  });
}

function waitForReject(socket: WebSocket) {
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for rejected upgrade")), 2000);
    const finish = (status: number) => {
      clearTimeout(timer);
      resolve(status);
    };
    socket.once("open", () => {
      clearTimeout(timer);
      reject(new Error("connection should have been rejected"));
    });
    socket.once("unexpected-response", (_req, res) => finish(res.statusCode ?? 0));
    socket.once("error", (error) => {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode) finish(statusCode);
    });
  });
}

function waitForClose(socket: WebSocket) {
  return new Promise<{ code: number; reason: string }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for socket close")), 2000);
    socket.once("close", (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: String(reason) });
    });
  });
}

function holdOpenSocket(port: number, token: string) {
  return new Promise<{ destroy: () => void }>((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port }, () => {
      socket.write(
        `GET /?token=${encodeURIComponent(token)} HTTP/1.1\r\n` +
          "Host: 127.0.0.1\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
          "Sec-WebSocket-Version: 13\r\n" +
          "\r\n"
      );
    });
    socket.once("error", reject);
    socket.once("data", (chunk) => {
      if (!String(chunk).includes("101")) {
        reject(new Error(`upgrade failed: ${String(chunk)}`));
        return;
      }
      resolve({ destroy: () => socket.destroy() });
    });
  });
}

describe("ws gateway", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("defaults heartbeat timeout to 10 seconds", async () => {
    assert.equal(HEARTBEAT_TIMEOUT_MS, 10_000);
    const gateway = createWsGateway({ pool });
    assert.equal(gateway.heartbeatTimeoutMs, 10_000);
    await gateway.shutdown();
  });

  test("rejects missing, invalid, and revoked access tokens", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const missing = connect(port);
      assert.equal(await waitForReject(missing), 401);

      const invalid = connect(port, "not-a-jwt");
      assert.equal(await waitForReject(invalid), 401);

      const session = await createSession();
      const accepted = connect(port, session.accessToken);
      await waitForOpen(accepted);
      assert.equal(gateway.connectionCount(), 1);
      assert.equal(gateway.connections()[0]?.userId, session.user.id);
      accepted.close();
      await waitForClose(accepted);

      await revoke(pool, { refreshToken: session.refreshToken });
      const revoked = connect(port, session.accessToken);
      assert.equal(await waitForReject(revoked), 401);
      assert.equal(gateway.connectionCount(), 0);
    } finally {
      await gateway.shutdown();
    }
  });

  test("drops a connection that misses heartbeat", async () => {
    const gateway = createWsGateway({
      pool,
      heartbeatTimeoutMs: 250,
      heartbeatIntervalMs: 50
    });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const session = await createSession();
      const silent = connect(port, session.accessToken, { autoPong: false });
      await waitForOpen(silent);
      assert.equal(gateway.connectionCount(), 1);

      const closed = await Promise.race([
        waitForClose(silent),
        delay(1500).then(() => {
          throw new Error("silent connection was not dropped after heartbeat timeout");
        })
      ]);
      assert.equal(closed.code, 4000);
      assert.equal(gateway.connectionCount(), 0);

      const alive = connect(port, session.accessToken, { autoPong: true });
      await waitForOpen(alive);
      await delay(400);
      assert.equal(alive.readyState, WebSocket.OPEN);
      assert.equal(gateway.connectionCount(), 1);
      alive.close();
      await waitForClose(alive);
    } finally {
      await gateway.shutdown();
    }
  });

  test("graceful shutdown stops accepting and closes clients", async () => {
    const gateway = createWsGateway({
      pool,
      heartbeatTimeoutMs: 10_000,
      shutdownGraceMs: 400
    });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const client = connect(port, session.accessToken);
    await waitForOpen(client);
    assert.equal(gateway.connectionCount(), 1);

    const closed = waitForClose(client);
    await gateway.shutdown();
    const result = await closed;
    assert.equal(result.code, 1001);
    assert.equal(gateway.connectionCount(), 0);
    assert.equal(gateway.isAccepting(), false);

    const held = createWsGateway({
      pool,
      heartbeatTimeoutMs: 10_000,
      shutdownGraceMs: 400
    });
    await held.listen(0, "127.0.0.1");
    const heldPort = listenPort(held);
    const raw = await holdOpenSocket(heldPort, session.accessToken);
    assert.equal(held.connectionCount(), 1);

    const shutdownPromise = held.shutdown();
    const deadline = Date.now() + 1000;
    while (held.isAccepting() && Date.now() < deadline) {
      await delay(5);
    }
    assert.equal(held.isAccepting(), false);
    const refused = connect(heldPort, session.accessToken);
    assert.equal(await waitForReject(refused), 503);
    await shutdownPromise;
    raw.destroy();
    assert.equal(held.connectionCount(), 0);
  });
});
