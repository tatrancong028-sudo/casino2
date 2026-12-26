import {
  WS_EVENTS,
  computeTimeOffset,
  createEnvelope,
  isHeartbeatMessage,
  parseEnvelope,
  serverNow,
  type ClockOffset,
  type WsEnvelope
} from "@casino/shared";

export type HydratedTable = {
  roomId: string;
  state: unknown;
  revision: number;
  updatedAt: number | null;
};

export type SocketLike = {
  readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  addEventListener?: (type: string, listener: (event: { data?: unknown }) => void) => void;
  on?: (type: string, listener: (...args: unknown[]) => void) => void;
};

export type WsClientOptions = {
  url: string;
  token: string;
  createSocket?: (url: string) => SocketLike;
  reconnect?: boolean;
  reconnectMinDelayMs?: number;
  reconnectMaxDelayMs?: number;
  autoSyncClock?: boolean;
  now?: () => number;
};

type Handler = (payload: unknown, envelope: WsEnvelope) => void;

const OPEN = 1;

function withToken(url: string, token: string): string {
  const parsed = new URL(url);
  if (!parsed.searchParams.get("token") && !parsed.searchParams.get("access_token")) {
    parsed.searchParams.set("token", token);
  }
  return parsed.toString();
}

function defaultSocket(url: string): SocketLike {
  const ctor = (globalThis as { WebSocket?: new (url: string) => SocketLike }).WebSocket;
  if (!ctor) throw new Error("WebSocket is not available");
  return new ctor(url);
}

function onSocket(socket: SocketLike, type: string, listener: (...args: unknown[]) => void) {
  if (typeof socket.on === "function") {
    socket.on(type, listener);
    return;
  }
  socket.addEventListener?.(type, (event) => listener(event));
}

function messageText(data: unknown): string {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data as ArrayBufferView);
  }
  if (data && typeof data === "object" && "data" in data) {
    return messageText((data as { data: unknown }).data);
  }
  return String(data);
}

function roomIdFromPayload(payload: unknown): string | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as { roomId?: unknown; tableId?: unknown };
  const raw = record.roomId ?? record.tableId;
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

function delay(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function createWsClient(options: WsClientOptions) {
  const createSocket = options.createSocket ?? defaultSocket;
  const reconnectEnabled = options.reconnect ?? true;
  const reconnectMinDelayMs = options.reconnectMinDelayMs ?? 150;
  const reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 2_000;
  const autoSyncClock = options.autoSyncClock ?? true;
  const now = options.now ?? Date.now;
  const endpoint = withToken(options.url, options.token);

  const handlers = new Map<string, Set<Handler>>();
  const rooms = new Set<string>();
  const tables = new Map<string, HydratedTable>();

  let socket: SocketLike | undefined;
  let nextSeq = 1;
  let generation = 0;
  let closedByUser = false;
  let connecting: Promise<void> | undefined;
  let reconnecting = false;
  let connectionId: string | undefined;
  let offset: ClockOffset | undefined;
  let lastConnectedRooms: string[] = [];

  function emit(event: string, payload: unknown, envelope: WsEnvelope) {
    const set = handlers.get(event);
    if (!set) return;
    for (const handler of set) handler(payload, envelope);
  }

  function send(event: string, payload: unknown) {
    if (!socket || socket.readyState !== OPEN) {
      throw new Error("WebSocket is not open");
    }
    const envelope = createEnvelope(event, payload, nextSeq, now());
    nextSeq += 1;
    socket.send(JSON.stringify(envelope));
    return envelope;
  }

  function waitForEvent(event: string, timeoutMs = 2_000): Promise<WsEnvelope> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off(event, handler);
        reject(new Error(`timed out waiting for ${event}`));
      }, timeoutMs);
      const handler: Handler = (_payload, envelope) => {
        clearTimeout(timer);
        off(event, handler);
        resolve(envelope);
      };
      on(event, handler);
    });
  }

  function on(event: string, handler: Handler) {
    const set = handlers.get(event) ?? new Set<Handler>();
    set.add(handler);
    handlers.set(event, set);
  }

  function off(event: string, handler: Handler) {
    handlers.get(event)?.delete(handler);
  }

  function applyHydrated(payload: unknown) {
    const roomId = roomIdFromPayload(payload);
    if (!roomId || payload === null || typeof payload !== "object") return;
    const record = payload as {
      state?: unknown;
      revision?: unknown;
      updatedAt?: unknown;
    };
    tables.set(roomId, {
      roomId,
      state: record.state ?? null,
      revision: typeof record.revision === "number" ? record.revision : 0,
      updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : null
    });
    rooms.add(roomId);
  }

  async function restoreTables() {
    const wanted = new Set([...rooms, ...lastConnectedRooms]);
    for (const roomId of wanted) {
      rooms.add(roomId);
      send(WS_EVENTS.JOIN, { roomId });
      await waitForEvent(WS_EVENTS.HYDRATED);
    }
  }

  async function syncClock() {
    const clientSendAt = now();
    send(WS_EVENTS.TIME_SYNC, { client_time: clientSendAt });
    const synced = await waitForEvent(WS_EVENTS.TIME_SYNCED);
    const clientRecvAt = now();
    const payload = synced.payload as { client_time?: unknown; server_recv_time?: unknown };
    const serverRecvAt =
      typeof payload.server_recv_time === "number" ? payload.server_recv_time : synced.server_time;
    offset = computeTimeOffset({
      clientSendAt: typeof payload.client_time === "number" ? payload.client_time : clientSendAt,
      serverRecvAt,
      serverSendAt: synced.server_time,
      clientRecvAt
    });
    return offset;
  }

  function bind(current: SocketLike, currentGeneration: number) {
    onSocket(current, "message", (raw) => {
      if (currentGeneration !== generation) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(messageText(raw)) as unknown;
      } catch {
        return;
      }
      if (isHeartbeatMessage(parsed)) {
        if (parsed.type === "ping" && current.readyState === OPEN) {
          current.send(JSON.stringify({ type: "pong" }));
        }
        return;
      }
      const result = parseEnvelope(parsed);
      if (!result.ok) return;
      const envelope = result.envelope;
      if (envelope.event === WS_EVENTS.CONNECTED) {
        const payload = envelope.payload as { connectionId?: unknown; rooms?: unknown };
        connectionId = typeof payload.connectionId === "string" ? payload.connectionId : undefined;
        lastConnectedRooms = Array.isArray(payload.rooms)
          ? payload.rooms.filter((room): room is string => typeof room === "string" && room.trim() !== "")
          : [];
        for (const roomId of lastConnectedRooms) rooms.add(roomId);
      }
      if (envelope.event === WS_EVENTS.JOINED) {
        const roomId = roomIdFromPayload(envelope.payload);
        if (roomId) rooms.add(roomId);
      }
      if (envelope.event === WS_EVENTS.LEFT) {
        const roomId = roomIdFromPayload(envelope.payload);
        if (roomId) {
          rooms.delete(roomId);
          tables.delete(roomId);
          lastConnectedRooms = lastConnectedRooms.filter((id) => id !== roomId);
        }
      }
      if (envelope.event === WS_EVENTS.HYDRATED) applyHydrated(envelope.payload);
      emit(envelope.event, envelope.payload, envelope);
    });

    onSocket(current, "close", () => {
      if (currentGeneration !== generation) return;
      socket = undefined;
      connectionId = undefined;
      if (!closedByUser && reconnectEnabled) {
        void reconnectLoop();
      }
    });
  }

  async function openSocket() {
    const currentGeneration = ++generation;
    nextSeq = 1;
    const current = createSocket(endpoint);
    socket = current;
    bind(current, currentGeneration);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out opening WebSocket")), 3_000);
      onSocket(current, "open", () => {
        clearTimeout(timer);
        resolve();
      });
      onSocket(current, "error", (error) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("WebSocket failed"));
      });
    });

    await waitForEvent(WS_EVENTS.CONNECTED);
    if (autoSyncClock) await syncClock();
    await restoreTables();
  }

  async function reconnectLoop() {
    if (reconnecting || closedByUser) return;
    reconnecting = true;
    let waitMs = reconnectMinDelayMs;
    try {
      while (!closedByUser && reconnectEnabled) {
        await delay(waitMs);
        if (closedByUser) return;
        try {
          await openSocket();
          return;
        } catch {
          waitMs = Math.min(reconnectMaxDelayMs, waitMs * 2);
        }
      }
    } finally {
      reconnecting = false;
    }
  }

  async function connect() {
    closedByUser = false;
    if (socket && socket.readyState === OPEN && connectionId) return;
    if (!connecting) {
      connecting = openSocket().finally(() => {
        connecting = undefined;
      });
    }
    await connecting;
  }

  async function close() {
    closedByUser = true;
    generation += 1;
    const current = socket;
    socket = undefined;
    connectionId = undefined;
    if (current && current.readyState === OPEN) current.close();
  }

  async function join(roomId: string) {
    rooms.add(roomId);
    send(WS_EVENTS.JOIN, { roomId });
    const hydrated = await waitForEvent(WS_EVENTS.HYDRATED);
    return tables.get(roomId) ?? {
      roomId,
      state: (hydrated.payload as HydratedTable | undefined)?.state ?? null,
      revision: 0,
      updatedAt: null
    };
  }

  async function leave(roomId: string) {
    send(WS_EVENTS.LEAVE, { roomId });
    await waitForEvent(WS_EVENTS.LEFT);
  }

  async function hydrate(roomId: string) {
    send(WS_EVENTS.HYDRATE, { roomId });
    await waitForEvent(WS_EVENTS.HYDRATED);
    return tables.get(roomId);
  }

  return {
    connect,
    close,
    join,
    leave,
    hydrate,
    syncClock,
    on,
    off,
    rooms: () => [...rooms],
    tableState: (roomId: string) => tables.get(roomId),
    timeOffsetMs: () => offset?.offsetMs,
    clock: () => offset,
    serverNow: () => serverNow(offset?.offsetMs ?? 0, now()),
    connectionId: () => connectionId,
    isOpen: () => Boolean(socket && socket.readyState === OPEN)
  };
}
