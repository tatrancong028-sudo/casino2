import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WS_ERROR_CODES, WS_EVENTS, createEnvelope } from "@casino/shared/protocol";
import { GAME_CODES } from "@casino/shared/games";
import {
  WS_READY,
  createWsClient,
  type CloseEventLike,
  type MessageEventLike,
  type WebSocketLike
} from "../src/index.js";

type ListenerMap = {
  open: Array<(event: unknown) => void>;
  message: Array<(event: MessageEventLike) => void>;
  close: Array<(event: CloseEventLike) => void>;
  error: Array<(event: unknown) => void>;
};

class FakeSocket implements WebSocketLike {
  readyState: number = WS_READY.CONNECTING;
  readonly sent: string[] = [];
  readonly url: string;
  private readonly listeners: ListenerMap = { open: [], message: [], close: [], error: [] };

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: "open", listener: (event: unknown) => void): void;
  addEventListener(type: "message", listener: (event: MessageEventLike) => void): void;
  addEventListener(type: "close", listener: (event: CloseEventLike) => void): void;
  addEventListener(type: "error", listener: (event: unknown) => void): void;
  addEventListener(type: keyof ListenerMap, listener: (...args: never[]) => void): void {
    this.listeners[type].push(listener as never);
  }

  send(data: string): void {
    if (this.readyState !== WS_READY.OPEN) throw new Error("socket is not open");
    this.sent.push(data);
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === WS_READY.CLOSED) return;
    this.readyState = WS_READY.CLOSED;
    for (const listener of this.listeners.close) listener({ code, reason });
  }

  open(): void {
    this.readyState = WS_READY.OPEN;
    for (const listener of this.listeners.open) listener({});
  }

  fail(): void {
    this.readyState = WS_READY.CLOSED;
    for (const listener of this.listeners.error) listener({});
    for (const listener of this.listeners.close) listener({ code: 1006, reason: "failed" });
  }

  receive(data: unknown): void {
    const raw = typeof data === "string" ? data : JSON.stringify(data);
    for (const listener of this.listeners.message) listener({ data: raw });
  }
}

function createHarness(options?: { failFirst?: number; autoOpen?: boolean }) {
  const sockets: FakeSocket[] = [];
  let failuresLeft = options?.failFirst ?? 0;
  const autoOpen = options?.autoOpen ?? true;

  class TrackingSocket extends FakeSocket {
    constructor(url: string) {
      super(url);
      sockets.push(this);
      queueMicrotask(() => {
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          this.fail();
          return;
        }
        if (autoOpen) this.open();
      });
    }
  }

  return { sockets, TrackingSocket };
}

async function waitFor(predicate: () => boolean, timeoutMs = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out");
    await delay(10);
  }
}

describe("ws sdk", () => {
  test("queues packets until the socket is open, then flushes them in order", async () => {
    const { sockets, TrackingSocket } = createHarness({ autoOpen: false });
    const client = createWsClient({
      url: "ws://sdk.test/ws",
      token: "token-1",
      WebSocketImpl: TrackingSocket,
      heartbeatIntervalMs: 0,
      autoRetry: false
    });

    const first = client.send(WS_EVENTS.JOIN, { roomId: "tai-xiu-1" });
    const second = client.send(WS_EVENTS.LEAVE, { roomId: "tai-xiu-1" });
    assert.equal(client.pendingCount, 2);
    assert.equal(first.seq_id, 1);
    assert.equal(second.seq_id, 2);
    assert.equal(first.event, "join");
    assert.deepEqual(first.payload, { roomId: "tai-xiu-1" });
    assert.equal(typeof first.server_time, "number");

    const connecting = client.connect();
    await waitFor(() => sockets.length === 1);
    assert.equal(sockets[0]?.sent.length, 0);
    assert.match(sockets[0]?.url ?? "", /token=token-1/);

    sockets[0]?.open();
    await connecting;
    assert.equal(client.pendingCount, 0);
    assert.equal(sockets[0]?.sent.length, 2);

    const flushed = sockets[0]?.sent.map((frame) => JSON.parse(frame) as Record<string, unknown>) ?? [];
    assert.deepEqual(
      flushed.map((frame) => frame.event),
      ["join", "leave"]
    );
    for (const frame of flushed) {
      assert.equal(typeof frame.event, "string");
      assert.ok("payload" in frame);
      assert.equal(typeof frame.seq_id, "number");
      assert.equal(typeof frame.server_time, "number");
    }

    client.disconnect();
  });

  test("auto-retries a failed connection and then sends the queued packet", async () => {
    const { sockets, TrackingSocket } = createHarness({ failFirst: 1 });
    const client = createWsClient({
      url: "ws://sdk.test/ws",
      WebSocketImpl: TrackingSocket,
      heartbeatIntervalMs: 0,
      retryBaseMs: 15,
      retryMaxMs: 15,
      maxRetries: 3
    });

    const reconnects: number[] = [];
    client.on("reconnecting", (message) => {
      reconnects.push((message.payload as { attempt: number }).attempt);
    });

    client.send(WS_EVENTS.JOIN, { roomId: "slot-1" });
    await client.connect();
    await waitFor(() => (sockets[1]?.sent.length ?? 0) > 0);

    assert.equal(sockets.length, 2);
    assert.ok(reconnects.length >= 1);
    assert.equal(client.readyState, "open");
    assert.equal(client.pendingCount, 0);
    const frame = JSON.parse(sockets[1]?.sent[0] ?? "{}") as { event?: string; payload?: { roomId?: string } };
    assert.equal(frame.event, "join");
    assert.equal(frame.payload?.roomId, "slot-1");

    client.disconnect();
  });

  test("delivers one server event to every subscribed game module", async () => {
    const { sockets, TrackingSocket } = createHarness();
    const client = createWsClient({
      url: "ws://sdk.test/ws",
      WebSocketImpl: TrackingSocket,
      heartbeatIntervalMs: 0,
      autoRetry: false
    });

    const taiXiu: string[] = [];
    const baccarat: string[] = [];
    client.on(WS_EVENTS.JOINED, (message) => {
      taiXiu.push((message.payload as { roomId: string }).roomId);
    });
    client.on(WS_EVENTS.JOINED, (message) => {
      baccarat.push((message.payload as { roomId: string }).roomId);
    });

    const local: string[] = [];
    client.on("table:ready", (message) => {
      local.push(String(message.payload));
    });
    client.emit("table:ready", "bau-cua");

    await client.connect();
    sockets[0]?.receive(createEnvelope(WS_EVENTS.JOINED, { roomId: "baccarat-1" }, 2, 1_700_000_000_100));
    await waitFor(() => taiXiu.length === 1 && baccarat.length === 1);

    assert.deepEqual(taiXiu, ["baccarat-1"]);
    assert.deepEqual(baccarat, ["baccarat-1"]);
    assert.deepEqual(local, ["bau-cua"]);
    assert.deepEqual([...GAME_CODES], [
      "tai-xiu",
      "slot",
      "baccarat",
      "poker",
      "tien-len",
      "ba-cay",
      "xoc-dia",
      "lo-de",
      "bau-cua"
    ]);

    client.disconnect();
  });

  test("keeps heartbeat ping and pong compatible with the gateway", async () => {
    const { sockets, TrackingSocket } = createHarness();
    const client = createWsClient({
      url: "ws://sdk.test/ws",
      WebSocketImpl: TrackingSocket,
      heartbeatIntervalMs: 0,
      autoRetry: false
    });

    const beats: string[] = [];
    client.on("heartbeat", (message) => {
      beats.push((message.payload as { type: string }).type);
    });
    const envelopes: string[] = [];
    client.on("*", (message) => {
      envelopes.push(message.event);
    });

    await client.connect();
    sockets[0]?.receive({ type: "ping" });
    await waitFor(() => (sockets[0]?.sent.length ?? 0) > 0);
    assert.deepEqual(JSON.parse(sockets[0]?.sent[0] ?? "{}"), { type: "pong" });

    sockets[0]?.receive({ type: "pong", serverTime: 1_700_000_000_200 });
    client.ping();
    await waitFor(() => beats.includes("pong") && (sockets[0]?.sent.length ?? 0) >= 2);
    assert.deepEqual(JSON.parse(sockets[0]?.sent[1] ?? "{}"), { type: "ping" });
    assert.equal(client.serverTime, 1_700_000_000_200);
    assert.deepEqual(beats, ["ping", "pong"]);
    assert.equal(envelopes.includes("ping"), false);

    client.disconnect();
  });

  test("emits a shared error code when an inbound frame is not a valid envelope", async () => {
    const { sockets, TrackingSocket } = createHarness();
    const client = createWsClient({
      url: "ws://sdk.test/ws",
      WebSocketImpl: TrackingSocket,
      heartbeatIntervalMs: 0,
      autoRetry: false
    });

    const errors: Array<{ code?: string; field?: string }> = [];
    client.on(WS_EVENTS.ERROR, (message) => {
      errors.push(message.payload as { code?: string; field?: string });
    });

    await client.connect();
    sockets[0]?.receive({ event: WS_EVENTS.JOINED, payload: { roomId: "poker-1" }, server_time: Date.now() });
    sockets[0]?.receive("not-json");
    sockets[0]?.receive(
      createEnvelope(WS_EVENTS.ERROR, { code: WS_ERROR_CODES.UNKNOWN_EVENT, message: "Unknown event" }, 3)
    );
    await waitFor(() => errors.length === 3);

    assert.equal(errors[0]?.code, WS_ERROR_CODES.MISSING_FIELD);
    assert.equal(errors[0]?.field, "seq_id");
    assert.equal(errors[1]?.code, WS_ERROR_CODES.INVALID_JSON);
    assert.equal(errors[2]?.code, WS_ERROR_CODES.UNKNOWN_EVENT);

    client.disconnect();
  });
});
