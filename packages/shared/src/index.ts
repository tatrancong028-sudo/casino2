export const COIN_UNIT = "xu" as const;

export const ACCOUNT_TYPES = [
  "AVAILABLE",
  "LOCKED",
  "FEE",
  "JACKPOT",
  "HOUSE",
  "ISSUANCE"
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const GAME_CODES = [
  "tai-xiu",
  "slot",
  "baccarat",
  "poker",
  "tien-len",
  "ba-cay",
  "xoc-dia",
  "lo-de",
  "bau-cua"
] as const;

export type GameCode = (typeof GAME_CODES)[number];

export type HealthStatus = {
  status: "ok";
  service: string;
};

export function health(service: string): HealthStatus {
  return { status: "ok", service };
}

export {
  asBigInt,
  assertPositiveInteger,
  createPool,
  requireEnv,
  withTransaction,
  type DbClient,
  type DbPool
} from "./db.js";

export {
  CLIENT_EVENTS,
  WS_ERROR_CODE_LIST,
  WS_ERROR_CODES,
  WS_EVENTS,
  createEnvelope,
  isHeartbeatMessage,
  isWsErrorCode,
  parseEnvelope,
  parseEnvelopeJson,
  type EnvelopeParseFailure,
  type EnvelopeParseResult,
  type EnvelopeParseSuccess,
  type WsEnvelope,
  type WsErrorCode,
  type WsErrorPayload,
  type WsEvent
} from "./protocol.js";

export {
  computeTimeOffset,
  isClockSample,
  serverNow,
  type ClockOffset,
  type ClockSample
} from "./clock.js";
