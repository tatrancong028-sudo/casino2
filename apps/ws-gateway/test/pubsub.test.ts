import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { register } from "@casino/account";
import { WS_EVENTS, createEnvelope, createPool, type DbPool } from "@casino/shared";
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
  const username = unique("ps");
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

type Inbox = {
  messages: Array<Record<string, unknown>>;
  waitFor: (predicate: (message: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<Record<string, unknown>>;
};

function inbox(socket: WebSocket): Inbox {
  const messages: Array<Record<string, unknown>> = [];
  const waiters: Array<{
    predicate: (message: Record<string, unknown>) => boolean;
    resolve: (message: Record<string, unknown>) => void;
  }> = [];

  socket.on("message", (data) => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(String(data)) as Record<string, unknown>;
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
    waitFor(predicate, timeoutMs = 2000) {
      const existing = messages.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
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

function fanoutPayload(message: Record<string, unknown>) {
  const payload = message.payload;
  if (!payload || typeof payload !== "object") return undefined;
  return (payload as { payload?: unknown }).payload;
}

function isFanout(message: Record<string, unknown>, payload: unknown) {
  return message.event === WS_EVENTS.MESSAGE && JSON.stringify(fanoutPayload(message)) === JSON.stringify(payload);
}

async function openClient(port: number) {
  const session = await createSession();
  const socket = connect(port, session.accessToken);
  const box = inbox(socket);
  await waitForOpen(socket);
  await box.waitFor((message) => message.event === WS_EVENTS.CONNECTED);
  return { session, socket, box };
}

async function joinRoom(client: Awaited<ReturnType<typeof openClient>>, roomId: string) {
  client.socket.send(JSON.stringify(createEnvelope(WS_EVENTS.JOIN, { roomId }, 1)));
  await client.box.waitFor(
    (message) =>
      message.event === WS_EVENTS.JOINED &&
      Boolean(message.payload) &&
      typeof message.payload === "object" &&
      (message.payload as { roomId?: string }).roomId === roomId
  );
}

async function expectNoFanout(box: Inbox, payload: unknown, waitMs = 250) {
  await delay(waitMs);
  assert.equal(
    box.messages.some((message) => isFanout(message, payload)),
    false,
    `unexpected fan-out ${JSON.stringify(payload)} in ${JSON.stringify(box.messages)}`
  );
}

describe("ws redis pub/sub", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("delivers a message to one user and not another", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const target = await openClient(port);
      const other = await openClient(port);
      const payload = { kind: "user-note", xu: 5 };

      const receivers = await gateway.publishUser(target.session.user.id, payload);
      assert.ok(receivers >= 1);

      const delivered = await target.box.waitFor((message) => isFanout(message, payload));
      const body = delivered.payload as { target?: string; userId?: string };
      assert.equal(body.target, "user");
      assert.equal(body.userId, target.session.user.id);
      await expectNoFanout(other.box, payload);

      target.socket.close();
      other.socket.close();
      await Promise.all([waitForClose(target.socket), waitForClose(other.socket)]);
    } finally {
      await gateway.shutdown();
    }
  });

  test("delivers a room message only to members of that table", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const roomId = unique("table");
    const otherRoom = unique("other");

    try {
      const memberA = await openClient(port);
      const memberB = await openClient(port);
      const outsider = await openClient(port);
      await joinRoom(memberA, roomId);
      await joinRoom(memberB, roomId);
      await joinRoom(outsider, otherRoom);

      const payload = { kind: "room-state", table: roomId };
      const receivers = await gateway.publishRoom(roomId, payload);
      assert.ok(receivers >= 1);

      await memberA.box.waitFor((message) => isFanout(message, payload));
      await memberB.box.waitFor((message) => isFanout(message, payload));
      await expectNoFanout(outsider.box, payload);

      memberA.socket.close();
      memberB.socket.close();
      outsider.socket.close();
      await Promise.all([waitForClose(memberA.socket), waitForClose(memberB.socket), waitForClose(outsider.socket)]);
    } finally {
      await gateway.shutdown();
    }
  });

  test("broadcasts a server message to every local connection", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const first = await openClient(port);
      const second = await openClient(port);
      const payload = { kind: "server-notice", text: "bảo trì sảnh" };

      const receivers = await gateway.publishServer(payload);
      assert.ok(receivers >= 1);

      await first.box.waitFor((message) => isFanout(message, payload));
      await second.box.waitFor((message) => isFanout(message, payload));

      first.socket.close();
      second.socket.close();
      await Promise.all([waitForClose(first.socket), waitForClose(second.socket)]);
    } finally {
      await gateway.shutdown();
    }
  });

  test("two gateway instances both deliver a broadcast published by either instance", async () => {
    const gatewayA = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    const gatewayB = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gatewayA.listen(0, "127.0.0.1");
    await gatewayB.listen(0, "127.0.0.1");
    const portA = listenPort(gatewayA);
    const portB = listenPort(gatewayB);

    try {
      const clientA = await openClient(portA);
      const clientB = await openClient(portB);
      const roomId = unique("cross");
      await joinRoom(clientA, roomId);
      await joinRoom(clientB, roomId);

      const fromA = { kind: "cross-node", origin: "A", n: 1 };
      await gatewayA.publishServer(fromA);
      await clientA.box.waitFor((message) => isFanout(message, fromA));
      await clientB.box.waitFor((message) => isFanout(message, fromA));

      const fromB = { kind: "cross-node", origin: "B", n: 2 };
      await gatewayB.publishServer(fromB);
      await clientA.box.waitFor((message) => isFanout(message, fromB));
      await clientB.box.waitFor((message) => isFanout(message, fromB));

      const userCross = { kind: "cross-user", to: clientB.session.user.id };
      await gatewayA.publishUser(clientB.session.user.id, userCross);
      await clientB.box.waitFor((message) => isFanout(message, userCross));
      await expectNoFanout(clientA.box, userCross);

      const roomCross = { kind: "cross-room", roomId };
      await gatewayB.publishRoom(roomId, roomCross);
      await clientA.box.waitFor((message) => isFanout(message, roomCross));
      await clientB.box.waitFor((message) => isFanout(message, roomCross));

      clientA.socket.close();
      clientB.socket.close();
      await Promise.all([waitForClose(clientA.socket), waitForClose(clientB.socket)]);
    } finally {
      await gatewayA.shutdown();
      await gatewayB.shutdown();
    }
  });
});
