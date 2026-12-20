export const WS_ERROR_CODES = {
  INVALID_JSON: "INVALID_JSON",
  INVALID_ENVELOPE: "INVALID_ENVELOPE",
  MISSING_FIELD: "MISSING_FIELD",
  UNKNOWN_EVENT: "UNKNOWN_EVENT",
  INVALID_PAYLOAD: "INVALID_PAYLOAD",
  TOKEN_REQUIRED: "TOKEN_REQUIRED",
  INVALID_TOKEN: "INVALID_TOKEN",
  SESSION_REVOKED: "SESSION_REVOKED",
  SHUTTING_DOWN: "SHUTTING_DOWN"
} as const;

export type WsErrorCode = (typeof WS_ERROR_CODES)[keyof typeof WS_ERROR_CODES];

export const WS_ERROR_CODE_LIST: readonly WsErrorCode[] = Object.values(WS_ERROR_CODES);

export const WS_EVENTS = {
  CONNECTED: "connected",
  JOIN: "join",
  JOINED: "joined",
  LEAVE: "leave",
  LEFT: "left",
  MESSAGE: "message",
  ERROR: "error",
  TIME_SYNC: "time_sync",
  TIME_SYNCED: "time_synced",
  HYDRATE: "hydrate",
  HYDRATED: "hydrated"
} as const;

export type WsEvent = (typeof WS_EVENTS)[keyof typeof WS_EVENTS];

export const CLIENT_EVENTS = [
  WS_EVENTS.JOIN,
  WS_EVENTS.LEAVE,
  WS_EVENTS.TIME_SYNC,
  WS_EVENTS.HYDRATE
] as const;

export type WsEnvelope<T = unknown> = {
  event: string;
  payload: T;
  seq_id: number;
  server_time: number;
};

export type WsErrorPayload = {
  code: WsErrorCode;
  message: string;
  field?: string;
};

export type EnvelopeParseFailure = {
  ok: false;
  code: WsErrorCode;
  message: string;
  field?: string;
};

export type EnvelopeParseSuccess<T = unknown> = {
  ok: true;
  envelope: WsEnvelope<T>;
};

export type EnvelopeParseResult<T = unknown> = EnvelopeParseSuccess<T> | EnvelopeParseFailure;

export function createEnvelope<T>(
  event: string,
  payload: T,
  seqId: number,
  serverTime = Date.now()
): WsEnvelope<T> {
  return {
    event,
    payload,
    seq_id: seqId,
    server_time: serverTime
  };
}

export function isHeartbeatMessage(value: unknown): value is { type: "ping" | "pong" } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as { type?: unknown; event?: unknown };
  if (record.event !== undefined) return false;
  return record.type === "ping" || record.type === "pong";
}

export function isWsErrorCode(value: string): value is WsErrorCode {
  return (WS_ERROR_CODE_LIST as readonly string[]).includes(value);
}

function missing(field: "event" | "payload" | "seq_id" | "server_time"): EnvelopeParseFailure {
  return {
    ok: false,
    code: WS_ERROR_CODES.MISSING_FIELD,
    message: `${field} is required`,
    field
  };
}

function invalid(message: string, field?: string): EnvelopeParseFailure {
  return {
    ok: false,
    code: WS_ERROR_CODES.INVALID_ENVELOPE,
    message,
    field
  };
}

export function parseEnvelope<T = unknown>(value: unknown): EnvelopeParseResult<T> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return invalid("Envelope must be a JSON object");
  }

  const record = value as Record<string, unknown>;

  if (!("event" in record) || record.event === undefined || record.event === null) {
    return missing("event");
  }
  if (typeof record.event !== "string" || record.event.trim() === "") {
    return invalid("event must be a non-empty string", "event");
  }

  if (!("payload" in record) || record.payload === undefined) {
    return missing("payload");
  }

  if (!("seq_id" in record) || record.seq_id === undefined || record.seq_id === null) {
    return missing("seq_id");
  }
  if (typeof record.seq_id !== "number" || !Number.isInteger(record.seq_id) || record.seq_id < 1) {
    return invalid("seq_id must be an integer >= 1", "seq_id");
  }

  if (!("server_time" in record) || record.server_time === undefined || record.server_time === null) {
    return missing("server_time");
  }
  if (typeof record.server_time !== "number" || !Number.isFinite(record.server_time)) {
    return invalid("server_time must be a unix millisecond timestamp", "server_time");
  }

  return {
    ok: true,
    envelope: {
      event: record.event.trim(),
      payload: record.payload as T,
      seq_id: record.seq_id,
      server_time: record.server_time
    }
  };
}

export function parseEnvelopeJson<T = unknown>(raw: string): EnvelopeParseResult<T> {
  try {
    return parseEnvelope<T>(JSON.parse(raw) as unknown);
  } catch {
    return {
      ok: false,
      code: WS_ERROR_CODES.INVALID_JSON,
      message: "Message is not valid JSON"
    };
  }
}
