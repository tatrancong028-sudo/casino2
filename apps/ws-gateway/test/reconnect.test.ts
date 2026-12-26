import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { register } from "@casino/account";
import { WS_ERROR_CODES, WS_EVENTS, createEnvelope, createPool, type DbPool } from "@casino/shared";
import { createWsClient } from "@casino/ws-client";
import WebSocket from "ws";
import { createWsGateway } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";
process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function createSession() {
  const username = unique("rc");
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

function connect(port: number, token: string) {
  return new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`);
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

function waitForClose(socket: WebSocket) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for socket close")), 2000);
    socket.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

type EnvelopeMessage = {
  event?: unknown;
  payload?: unknown;
  seq_id?: unknown;
  server_time?: unknown;
};

function inbox(socket: WebSocket) {
  const messages: EnvelopeMessage[] = [];
  const waiters: Array<{
    predicate: (message: EnvelopeMessage) => boolean;
    resolve: (message: EnvelopeMessage) => void;
  }> = [];

  socket.on("message", (data) => {
    let parsed: EnvelopeMessage;
    try {
      parsed = JSON.parse(String(data)) as EnvelopeMessage;
    } catch {
      return;
    }
    messages.push(parsed);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(parsed)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(parsed);
      }
    }
  });

  return {
    messages,
    waitFor(predicate: (message: EnvelopeMessage) => boolean, timeoutMs = 2000) {
      const existing = messages.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise<EnvelopeMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((waiter) => waiter.resolve === resolve);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error(`timed out waiting for message: ${JSON.stringify(messages)}`));
        }, timeoutMs);
        waiters.push({
          predicate,
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          }
        });
      });
    }
  };
}

async function waitUntil(predicate: () => boolean, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(25);
  }
  throw new Error("timed out waiting for condition");
}

describe("ws reconnect, hydration, and clock sync", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("computes client-server time offset from time_sync", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const client = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      createSocket: (url) => new WebSocket(url),
      reconnect: false
    });

    try {
      await client.connect();
      const clock = await client.syncClock();
      assert.equal(typeof clock.offsetMs, "number");
      assert.equal(typeof clock.rttMs, "number");
      assert.ok(Number.isFinite(clock.offsetMs));
      assert.ok(clock.rttMs >= 0);
      assert.ok(Math.abs(clock.offsetMs) < 1_000);
      assert.ok(Math.abs(client.serverNow() - Date.now()) < 1_000);
      assert.equal(client.timeOffsetMs(), clock.offsetMs);
    } finally {
      await client.close();
      await gateway.shutdown();
    }
  });

  test("hydrates table state after join", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const roomId = unique("table");
    const state = { phase: "betting", xu: 25, seats: 4 };
    const client = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      createSocket: (url) => new WebSocket(url),
      reconnect: false
    });

    try {
      await gateway.setRoomState(roomId, state);
      await client.connect();
      const hydrated = await client.join(roomId);
      assert.deepEqual(hydrated.state, state);
      assert.equal(hydrated.roomId, roomId);
      assert.ok(hydrated.revision >= 1);
      assert.deepEqual(client.tableState(roomId)?.state, state);
    } finally {
      await client.close();
      await gateway.shutdown();
    }
  });

  test("reconnects after a drop and restores table state", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const roomId = unique("table");
    const initial = { phase: "betting", xu: 10 };
    const updated = { phase: "locking", xu: 40 };
    let live: WebSocket | undefined;
    const client = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      createSocket: (url) => {
        live = new WebSocket(url);
        return live;
      },
      reconnectMinDelayMs: 50,
      reconnectMaxDelayMs: 200
    });

    try {
      await gateway.setRoomState(roomId, initial);
      await client.connect();
      await client.join(roomId);
      assert.deepEqual(client.tableState(roomId)?.state, initial);

      await gateway.setRoomState(roomId, updated);
      const firstId = client.connectionId();
      assert.ok(live);
      live.terminate();

      await waitUntil(() => client.isOpen() && client.connectionId() !== firstId);
      await waitUntil(() => JSON.stringify(client.tableState(roomId)?.state) === JSON.stringify(updated));
      assert.equal(client.rooms().includes(roomId), true);
      assert.deepEqual(client.tableState(roomId)?.state, updated);
      assert.equal(typeof client.timeOffsetMs(), "number");

      const delivered = { kind: "after-reconnect", n: 1 };
      await gateway.publishRoom(roomId, delivered);
      await waitUntil(() => client.isOpen());
    } finally {
      await client.close();
      await gateway.shutdown();
    }
  });

  test("a new client restores persisted rooms after reconnect", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const roomId = unique("table");
    const state = { phase: "revealing", xu: 15 };

    const first = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      createSocket: (url) => new WebSocket(url),
      reconnect: false
    });

    try {
      await gateway.setRoomState(roomId, state);
      await first.connect();
      await first.join(roomId);
      await first.close();

      const second = createWsClient({
        url: `ws://127.0.0.1:${port}/`,
        token: session.accessToken,
        createSocket: (url) => new WebSocket(url),
        reconnect: false
      });
      try {
        await second.connect();
        assert.equal(second.rooms().includes(roomId), true);
        assert.deepEqual(second.tableState(roomId)?.state, state);
      } finally {
        await second.close();
      }
    } finally {
      await gateway.shutdown();
    }
  });

  test("leave clears table restore and time_sync rejects a bad payload", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const session = await createSession();
    const roomId = unique("table");
    const client = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      createSocket: (url) => new WebSocket(url),
      reconnect: false
    });

    try {
      await gateway.setRoomState(roomId, { phase: "betting", xu: 5 });
      await client.connect();
      await client.join(roomId);
      await client.leave(roomId);
      await client.close();

      const restored = createWsClient({
        url: `ws://127.0.0.1:${port}/`,
        token: session.accessToken,
        createSocket: (url) => new WebSocket(url),
        reconnect: false
      });
      try {
        await restored.connect();
        assert.equal(restored.rooms().includes(roomId), false);
        assert.equal(restored.tableState(roomId), undefined);
      } finally {
        await restored.close();
      }

      const socket = connect(port, session.accessToken);
      const box = inbox(socket);
      await waitForOpen(socket);
      await box.waitFor((message) => message.event === WS_EVENTS.CONNECTED);
      socket.send(JSON.stringify(createEnvelope(WS_EVENTS.TIME_SYNC, {}, 1)));
      const error = await box.waitFor((message) => message.event === WS_EVENTS.ERROR);
      assert.equal((error.payload as { code?: string }).code, WS_ERROR_CODES.INVALID_PAYLOAD);
      socket.close();
      await waitForClose(socket);
    } finally {
      await gateway.shutdown();
    }
  });
});
