import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { register } from "@casino/account";
import {
  WS_ERROR_CODES,
  WS_EVENTS,
  createEnvelope,
  createPool,
  parseEnvelope,
  parseEnvelopeJson,
  type DbPool
} from "@casino/shared";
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
  const username = unique("pr");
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
  type?: unknown;
};

type Inbox = {
  messages: EnvelopeMessage[];
  waitFor: (predicate: (message: EnvelopeMessage) => boolean, timeoutMs?: number) => Promise<EnvelopeMessage>;
};

function inbox(socket: WebSocket): Inbox {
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

function assertEnvelope(message: EnvelopeMessage, event: string) {
  const parsed = parseEnvelope(message);
  assert.equal(parsed.ok, true, JSON.stringify(message));
  if (!parsed.ok) return;
  assert.equal(parsed.envelope.event, event);
  assert.equal(typeof parsed.envelope.seq_id, "number");
  assert.equal(typeof parsed.envelope.server_time, "number");
  assert.ok(parsed.envelope.seq_id >= 1);
  assert.ok(Number.isFinite(parsed.envelope.server_time));
}

async function openClient(port: number) {
  const session = await createSession();
  const socket = connect(port, session.accessToken);
  const box = inbox(socket);
  await waitForOpen(socket);
  const connected = await box.waitFor((message) => message.event === WS_EVENTS.CONNECTED);
  return { session, socket, box, connected };
}

describe("ws protocol envelope", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("accepts a valid envelope", async () => {
    const created = createEnvelope(WS_EVENTS.JOIN, { roomId: "table-1" }, 1, 1_700_000_000_000);
    assert.deepEqual(created, {
      event: "join",
      payload: { roomId: "table-1" },
      seq_id: 1,
      server_time: 1_700_000_000_000
    });
    const parsed = parseEnvelopeJson(JSON.stringify(created));
    assert.equal(parsed.ok, true);

    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const client = await openClient(port);
      assertEnvelope(client.connected, WS_EVENTS.CONNECTED);

      const roomId = unique("table");
      client.socket.send(JSON.stringify(createEnvelope(WS_EVENTS.JOIN, { roomId }, 1)));
      const joined = await client.box.waitFor((message) => message.event === WS_EVENTS.JOINED);
      assertEnvelope(joined, WS_EVENTS.JOINED);
      assert.deepEqual(joined.payload, { roomId });

      client.socket.close();
      await waitForClose(client.socket);
    } finally {
      await gateway.shutdown();
    }
  });

  test("rejects an envelope missing a required field", async () => {
    const missingSeq = parseEnvelope({
      event: WS_EVENTS.JOIN,
      payload: { roomId: "table-1" },
      server_time: Date.now()
    });
    assert.equal(missingSeq.ok, false);
    if (!missingSeq.ok) {
      assert.equal(missingSeq.code, WS_ERROR_CODES.MISSING_FIELD);
      assert.equal(missingSeq.field, "seq_id");
    }

    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const client = await openClient(port);
      client.socket.send(
        JSON.stringify({
          event: WS_EVENTS.JOIN,
          payload: { roomId: unique("table") },
          server_time: Date.now()
        })
      );
      const error = await client.box.waitFor((message) => message.event === WS_EVENTS.ERROR);
      assertEnvelope(error, WS_EVENTS.ERROR);
      const payload = error.payload as { code?: string; field?: string };
      assert.equal(payload.code, WS_ERROR_CODES.MISSING_FIELD);
      assert.equal(payload.field, "seq_id");
      assert.equal(
        client.box.messages.some((message) => message.event === WS_EVENTS.JOINED),
        false
      );

      client.socket.close();
      await waitForClose(client.socket);
    } finally {
      await gateway.shutdown();
    }
  });

  test("assigns increasing sequence ids on each connection", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const client = await openClient(port);
      assert.equal(client.connected.seq_id, 1);

      const roomId = unique("table");
      client.socket.send(JSON.stringify(createEnvelope(WS_EVENTS.JOIN, { roomId }, 1)));
      const joined = await client.box.waitFor((message) => message.event === WS_EVENTS.JOINED);
      assert.equal(joined.seq_id, 2);
      const hydrated = await client.box.waitFor((message) => message.event === WS_EVENTS.HYDRATED);
      assert.equal(hydrated.seq_id, 3);

      client.socket.send(JSON.stringify(createEnvelope(WS_EVENTS.LEAVE, { roomId }, 2)));
      const left = await client.box.waitFor((message) => message.event === WS_EVENTS.LEFT);
      assert.equal(left.seq_id, 4);
      assert.ok(Number(left.seq_id) > Number(hydrated.seq_id));
      assert.ok(Number(hydrated.seq_id) > Number(joined.seq_id));
      assert.ok(Number(joined.seq_id) > Number(client.connected.seq_id));

      const published = { kind: "seq-check", n: 1 };
      await gateway.publishUser(client.session.user.id, published);
      const delivered = await client.box.waitFor((message) => message.event === WS_EVENTS.MESSAGE);
      assertEnvelope(delivered, WS_EVENTS.MESSAGE);
      assert.equal(delivered.seq_id, 5);

      client.socket.close();
      await waitForClose(client.socket);
    } finally {
      await gateway.shutdown();
    }
  });

  test("returns a shared error code for an unknown event", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const client = await openClient(port);
      client.socket.send(JSON.stringify(createEnvelope("wallet.bet", { xu: 5 }, 1)));
      const error = await client.box.waitFor((message) => message.event === WS_EVENTS.ERROR);
      assertEnvelope(error, WS_EVENTS.ERROR);
      const payload = error.payload as { code?: string };
      assert.equal(payload.code, WS_ERROR_CODES.UNKNOWN_EVENT);
      assert.equal(Object.values(WS_ERROR_CODES).includes(payload.code as (typeof WS_ERROR_CODES)[keyof typeof WS_ERROR_CODES]), true);

      client.socket.send("not-json");
      const invalidJson = await client.box.waitFor(
        (message) => message.event === WS_EVENTS.ERROR && (message.payload as { code?: string }).code === WS_ERROR_CODES.INVALID_JSON
      );
      assert.equal((invalidJson.payload as { code?: string }).code, WS_ERROR_CODES.INVALID_JSON);

      client.socket.send(JSON.stringify({ type: "ping" }));
      const pong = await client.box.waitFor((message) => message.type === "pong");
      assert.equal(pong.type, "pong");

      client.socket.close();
      await waitForClose(client.socket);
    } finally {
      await gateway.shutdown();
    }
  });
});
