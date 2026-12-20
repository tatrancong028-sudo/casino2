import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createWsClient, type CloseEventLike, type MessageEventLike, type WebSocketLike, WS_READY } from "@casino/ws-sdk";
import { BetBoard } from "../src/bet.js";
import { ChipSet } from "../src/chips.js";
import { Countdown, bindCountdownToSdk, readCountdownFromPayload } from "../src/countdown.js";
import { SfxPlayer } from "../src/audio.js";
import { formatXu } from "../src/format.js";
import { ToastQueue } from "../src/toast.js";

class FakeBus {
  serverTime = 1_000_000;
  private readonly listeners = new Map<string, Set<(message: { event: string; payload: unknown; envelope?: { server_time?: number } }) => void>>();

  on(event: string, handler: (message: { event: string; payload: unknown; envelope?: { server_time?: number } }) => void): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(handler);
    this.listeners.set(event, set);
    return () => set.delete(handler);
  }

  emit(event: string, payload: unknown, serverTime = this.serverTime): void {
    this.serverTime = serverTime;
    const message = { event, payload, envelope: { server_time: serverTime } };
    for (const handler of this.listeners.get(event) ?? []) handler(message);
    if (event !== "*") {
      for (const handler of this.listeners.get("*") ?? []) handler(message);
    }
  }
}

describe("game ui library", () => {
  test("selects a chip denomination from the shared set", () => {
    const chips = new ChipSet();
    assert.deepEqual([...chips.values], [10, 50, 100, 500, 1000]);
    assert.equal(chips.selected, 10);
    assert.equal(chips.select(500), 500);
    assert.throws(() => chips.select(25));
  });

  test("rebet repeats the last committed xu and x2 doubles the current stake", () => {
    const board = new BetBoard({ balance: 2000, spots: ["a", "b"] });
    assert.equal(board.place("a", 100).ok, true);
    assert.equal(board.place("b", 50).ok, true);
    assert.equal(board.double().ok, true);
    assert.equal(board.currentTotal, 300);
    const committed = board.commit();
    assert.equal(committed.ok, true);
    assert.equal(board.balance, 1700);
    board.settle(0);
    const rebet = board.rebet();
    assert.equal(rebet.ok, true);
    assert.deepEqual(board.currentBets, { a: 200, b: 100 });
  });

  test("x2 and rebet refuse a stake above the virtual xu balance", () => {
    const board = new BetBoard({ balance: 150, spots: ["a"] });
    assert.equal(board.place("a", 100).ok, true);
    assert.equal(board.double().ok, false);
    board.clear();
    board.place("a", 100);
    board.commit();
    board.settle(0);
    board.setBalance(50);
    assert.equal(board.rebet().ok, false);
  });

  test("countdown reads remaining time from an SDK envelope", () => {
    let now = 5_000;
    const countdown = new Countdown({ now: () => now, urgentMs: 2_000 });
    const sdk = new FakeBus();
    const stop = bindCountdownToSdk(countdown, sdk);
    sdk.emit("round_state", { remaining_ms: 12_000 }, 8_000);
    assert.equal(countdown.snapshot.source, "sdk");
    assert.equal(countdown.snapshot.remainingSec, 12);
    now = 8_000;
    countdown.setServerTime(11_000);
    assert.equal(countdown.snapshot.remainingSec, 9);
    stop();
    countdown.stop();
  });

  test("countdown binds to the shared WebSocket SDK bus", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket implements WebSocketLike {
      readyState: number = WS_READY.CONNECTING;
      readonly url: string;
      private readonly listeners = {
        open: [] as Array<(event: unknown) => void>,
        message: [] as Array<(event: MessageEventLike) => void>,
        close: [] as Array<(event: CloseEventLike) => void>,
        error: [] as Array<(event: unknown) => void>
      };

      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }

      addEventListener(type: "open", listener: (event: unknown) => void): void;
      addEventListener(type: "message", listener: (event: MessageEventLike) => void): void;
      addEventListener(type: "close", listener: (event: CloseEventLike) => void): void;
      addEventListener(type: "error", listener: (event: unknown) => void): void;
      addEventListener(type: "open" | "message" | "close" | "error", listener: (...args: never[]) => void): void {
        this.listeners[type].push(listener as never);
      }

      send(): void {}

      close(code = 1000, reason = ""): void {
        this.readyState = WS_READY.CLOSED;
        for (const listener of this.listeners.close) listener({ code, reason });
      }

      open(): void {
        this.readyState = WS_READY.OPEN;
        for (const listener of this.listeners.open) listener({});
      }

      deliver(data: string): void {
        for (const listener of this.listeners.message) listener({ data });
      }
    }

    const client = createWsClient({
      url: "ws://game-ui.test/",
      WebSocketImpl: FakeSocket,
      heartbeatIntervalMs: 0,
      autoRetry: false
    });
    const countdown = new Countdown({ now: () => 20_000 });
    bindCountdownToSdk(countdown, client);
    const connected = client.connect();
    sockets[0]?.open();
    await connected;
    sockets[0]?.deliver(JSON.stringify({
      event: "round_state",
      payload: { betting_ends_at: 35_000 },
      seq_id: 1,
      server_time: 20_000
    }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(countdown.snapshot.source, "sdk");
    assert.equal(countdown.snapshot.remainingSec, 15);
    countdown.stop();
    client.disconnect();
  });

  test("sfx player records cues and stays silent while muted", () => {
    const player = new SfxPlayer({
      createContext: () => undefined
    });
    assert.equal(player.play("chip"), false);
    player.mute();
    player.play("rebet");
    player.play("double");
    assert.deepEqual(player.played, ["chip", "rebet", "double"]);
    assert.equal(player.muted, true);
  });

  test("toast queue keeps success and error messages for the table", () => {
    const toasts = new ToastQueue();
    const first = toasts.push("Rebet 150 xu", "success");
    toasts.push("Không đủ xu", "error");
    assert.equal(toasts.list().length, 2);
    toasts.dismiss(first.id);
    assert.equal(toasts.list()[0]?.tone, "error");
  });

  test("formats virtual xu and reads countdown payload aliases", () => {
    assert.equal(formatXu(1250), "1.250 xu");
    assert.deepEqual(readCountdownFromPayload({ remainingMs: 4000 }), { remainingMs: 4000 });
    assert.deepEqual(readCountdownFromPayload({ deadline: 99 }), { deadline: 99 });
  });
});
