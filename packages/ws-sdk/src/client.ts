import {
  WS_ERROR_CODES,
  WS_EVENTS,
  createEnvelope,
  isHeartbeatMessage,
  parseEnvelopeJson,
  type WsEnvelope,
  type WsErrorPayload
} from "@casino/shared/protocol";
import { EventBus, type BusHandler } from "./bus.js";
import { PacketQueue } from "./queue.js";
import {
  WS_READY,
  buildSocketUrl,
  defaultWebSocket,
  readMessageData,
  type WebSocketConstructor,
  type WebSocketLike
} from "./socket.js";

export const SESSION_REVOKED_CLOSE = 4001;
export const HEARTBEAT_TIMEOUT_CLOSE = 4000;
export const SERVER_SHUTDOWN_CLOSE = 1001;

export type WsClientOptions = {
  url: string;
  token?: string;
  WebSocketImpl?: WebSocketConstructor;
  autoRetry?: boolean;
  maxRetries?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  heartbeatIntervalMs?: number;
  now?: () => number;
};

export type WsClientState = "idle" | "connecting" | "open" | "reconnecting" | "closed";

type PendingConnect = {
  resolve: () => void;
  reject: (error: Error) => void;
};

function delayMs(attempt: number, baseMs: number, maxMs: number): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return exp;
}

export class WsClient {
  readonly bus = new EventBus();
  readonly queue = new PacketQueue<WsEnvelope>();

  private readonly url: string;
  private readonly token?: string;
  private readonly WebSocketImpl: WebSocketConstructor;
  private readonly autoRetry: boolean;
  private readonly maxRetries: number;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly now: () => number;

  private socket: WebSocketLike | undefined;
  private state: WsClientState = "idle";
  private nextSeq = 1;
  private retries = 0;
  private manualClose = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private inbound = new PacketQueue<string>();
  private draining = false;
  private pendingConnect: PendingConnect | undefined;
  private lastServerTime: number | undefined;
  lastPongAt = 0;

  constructor(options: WsClientOptions) {
    this.url = options.url;
    this.token = options.token;
    this.WebSocketImpl = options.WebSocketImpl ?? defaultWebSocket();
    this.autoRetry = options.autoRetry ?? true;
    this.maxRetries = options.maxRetries ?? 8;
    this.retryBaseMs = options.retryBaseMs ?? 250;
    this.retryMaxMs = options.retryMaxMs ?? 4_000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 3_000;
    this.now = options.now ?? Date.now;
  }

  get readyState(): WsClientState {
    return this.state;
  }

  get pendingCount(): number {
    return this.queue.size;
  }

  get lastSeqId(): number {
    return this.nextSeq - 1;
  }

  get serverTime(): number | undefined {
    return this.lastServerTime;
  }

  on<T = unknown>(event: string, handler: BusHandler<T>): () => void {
    return this.bus.on(event, handler);
  }

  once<T = unknown>(event: string, handler: BusHandler<T>): () => void {
    return this.bus.once(event, handler);
  }

  off<T = unknown>(event: string, handler: BusHandler<T>): void {
    this.bus.off(event, handler);
  }

  emit<T = unknown>(event: string, payload: T): void {
    this.bus.emit(event, payload);
  }

  connect(): Promise<void> {
    if (this.state === "open") return Promise.resolve();
    if (this.pendingConnect) {
      return new Promise((resolve, reject) => {
        const previous = this.pendingConnect;
        this.pendingConnect = {
          resolve: () => {
            previous?.resolve();
            resolve();
          },
          reject: (error) => {
            previous?.reject(error);
            reject(error);
          }
        };
      });
    }

    this.manualClose = false;
    this.retries = 0;
    return new Promise((resolve, reject) => {
      this.pendingConnect = { resolve, reject };
      this.openSocket(this.state === "closed" || this.state === "idle" ? "connecting" : "reconnecting");
    });
  }

  disconnect(code = 1000, reason = "client disconnect"): void {
    this.manualClose = true;
    this.clearRetry();
    this.stopHeartbeat();
    this.rejectConnect(new Error("WebSocket client disconnected"));
    this.state = "closed";
    const socket = this.socket;
    this.socket = undefined;
    if (socket && socket.readyState !== WS_READY.CLOSED && socket.readyState !== WS_READY.CLOSING) {
      socket.close(code, reason);
    }
    this.bus.emit("close", { code, reason });
  }

  send<T>(event: string, payload: T): WsEnvelope<T> {
    const envelope = createEnvelope(event, payload, this.nextSeq, this.now());
    this.nextSeq += 1;
    this.queue.enqueue(envelope);
    this.bus.emit("queued", envelope, envelope);
    this.flush();
    if (this.state === "idle" || this.state === "closed") {
      void this.connect().catch(() => undefined);
    }
    return envelope;
  }

  join(roomId: string): WsEnvelope<{ roomId: string }> {
    return this.send(WS_EVENTS.JOIN, { roomId });
  }

  leave(roomId: string): WsEnvelope<{ roomId: string }> {
    return this.send(WS_EVENTS.LEAVE, { roomId });
  }

  ping(): void {
    this.sendHeartbeat({ type: "ping" });
  }

  private openSocket(nextState: WsClientState): void {
    this.clearRetry();
    this.stopHeartbeat();
    this.state = nextState;
    this.bus.emit(nextState === "reconnecting" ? "reconnecting" : "connecting", {
      attempt: this.retries + 1,
      pending: this.queue.size
    });

    let socket: WebSocketLike;
    try {
      socket = new this.WebSocketImpl(buildSocketUrl(this.url, this.token));
    } catch (error) {
      this.handleDisconnect(1006, error instanceof Error ? error.message : "connect failed");
      return;
    }

    this.socket = socket;
    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      this.retries = 0;
      this.state = "open";
      this.lastPongAt = this.now();
      this.bus.emit("open", { pending: this.queue.size });
      this.startHeartbeat();
      this.flush();
      this.resolveConnect();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      this.inbound.enqueue(readMessageData(event.data));
      this.drainInbound();
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.handleDisconnect(event.code, event.reason);
    });
    socket.addEventListener("error", () => {
      if (this.socket !== socket) return;
      queueMicrotask(() => {
        if (this.socket !== socket) return;
        if (socket.readyState === WS_READY.OPEN) return;
        this.socket = undefined;
        try {
          socket.close();
        } catch {
          // The socket may already be closed after a failed upgrade.
        }
        this.handleDisconnect(1006, "socket error");
      });
    });
  }

  private handleDisconnect(code: number, reason: string): void {
    this.stopHeartbeat();
    this.bus.emit("close", { code, reason });

    if (this.manualClose) {
      this.state = "closed";
      return;
    }

    if (code === SESSION_REVOKED_CLOSE) {
      this.state = "closed";
      const payload: WsErrorPayload = {
        code: WS_ERROR_CODES.SESSION_REVOKED,
        message: reason || "Session revoked"
      };
      this.bus.emit(WS_EVENTS.ERROR, payload);
      this.rejectConnect(new Error(payload.message));
      return;
    }

    if (!this.autoRetry || this.retries >= this.maxRetries) {
      this.state = "closed";
      this.rejectConnect(new Error(reason || "WebSocket connection failed"));
      return;
    }

    this.retries += 1;
    const wait = delayMs(this.retries, this.retryBaseMs, this.retryMaxMs);
    this.state = "reconnecting";
    this.bus.emit("reconnecting", { attempt: this.retries, waitMs: wait, pending: this.queue.size });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.manualClose) return;
      this.openSocket("reconnecting");
    }, wait);
  }

  private flush(): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WS_READY.OPEN) return;

    while (this.queue.size > 0) {
      const envelope = this.queue.peek();
      if (!envelope) break;
      try {
        socket.send(JSON.stringify(envelope));
        this.queue.dequeue();
        this.bus.emit("sent", envelope, envelope);
      } catch {
        break;
      }
    }
  }

  private drainInbound(): void {
    if (this.draining) return;
    this.draining = true;
    while (this.inbound.size > 0) {
      const raw = this.inbound.dequeue();
      if (raw === undefined) break;
      this.handleRaw(raw);
    }
    this.draining = false;
  }

  private handleRaw(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      this.emitProtocolError(WS_ERROR_CODES.INVALID_JSON, "Message is not valid JSON");
      return;
    }

    if (isHeartbeatMessage(parsed)) {
      this.handleHeartbeat(parsed);
      return;
    }

    const result = parseEnvelopeJson(raw);
    if (!result.ok) {
      this.emitProtocolError(result.code, result.message, result.field);
      return;
    }

    const envelope = result.envelope;
    this.lastServerTime = envelope.server_time;
    if (envelope.event === WS_EVENTS.ERROR) {
      this.bus.emit(WS_EVENTS.ERROR, envelope.payload, envelope);
      return;
    }
    this.bus.emit(envelope.event, envelope.payload, envelope);
  }

  private handleHeartbeat(message: { type: "ping" | "pong"; serverTime?: unknown }): void {
    if (message.type === "ping") {
      this.sendHeartbeat({ type: "pong" });
      this.bus.emit("heartbeat", { type: "ping" });
      return;
    }
    this.lastPongAt = this.now();
    const serverTime = typeof message.serverTime === "number" ? message.serverTime : undefined;
    if (serverTime !== undefined) this.lastServerTime = serverTime;
    this.bus.emit("heartbeat", { type: "pong", serverTime });
  }

  private sendHeartbeat(body: { type: "ping" | "pong" }): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WS_READY.OPEN) return;
    socket.send(JSON.stringify(body));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    if (this.heartbeatIntervalMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      this.ping();
    }, this.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (!this.heartbeatTimer) return;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
  }

  private emitProtocolError(code: WsErrorPayload["code"], message: string, field?: string): void {
    const payload: WsErrorPayload = field ? { code, message, field } : { code, message };
    this.bus.emit(WS_EVENTS.ERROR, payload);
  }

  private resolveConnect(): void {
    const pending = this.pendingConnect;
    this.pendingConnect = undefined;
    pending?.resolve();
  }

  private rejectConnect(error: Error): void {
    const pending = this.pendingConnect;
    this.pendingConnect = undefined;
    pending?.reject(error);
  }

  private clearRetry(): void {
    if (!this.retryTimer) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }
}

export function createWsClient(options: WsClientOptions): WsClient {
  return new WsClient(options);
}
