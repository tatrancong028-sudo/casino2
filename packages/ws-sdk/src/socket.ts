export const WS_READY = {
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3
} as const;

export type MessageEventLike = {
  data: unknown;
};

export type CloseEventLike = {
  code: number;
  reason: string;
};

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: (event: unknown) => void): void;
  addEventListener(type: "message", listener: (event: MessageEventLike) => void): void;
  addEventListener(type: "close", listener: (event: CloseEventLike) => void): void;
  addEventListener(type: "error", listener: (event: unknown) => void): void;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

export function defaultWebSocket(): WebSocketConstructor {
  const ctor = (globalThis as { WebSocket?: WebSocketConstructor }).WebSocket;
  if (!ctor) {
    throw new Error("WebSocket is not available in this runtime");
  }
  return ctor;
}

export function buildSocketUrl(url: string, token?: string): string {
  if (!token) return url;
  const parsed = new URL(url);
  if (!parsed.searchParams.get("token") && !parsed.searchParams.get("access_token")) {
    parsed.searchParams.set("token", token);
  }
  return parsed.toString();
}

export function readMessageData(data: unknown): string {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data);
  }
  return String(data);
}
