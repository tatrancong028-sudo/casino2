import { health } from "@casino/shared";

export const serviceName = "ws-gateway";

export function getHealth() {
  return health(serviceName);
}

export { extractAccessToken } from "./auth.js";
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
  computeTimeOffset,
  serverNow,
  type ClockOffset,
  type ClockSample,
  type WsEnvelope,
  type WsErrorCode,
  type WsErrorPayload,
  type WsEvent
} from "@casino/shared";
export {
  createWsGateway,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  SHUTDOWN_GRACE_MS,
  type TrackedConnection,
  type WsGatewayOptions
} from "./gateway.js";
export {
  createRedisBus,
  LOBBY_CHANNEL,
  SERVER_CHANNEL,
  TABLE_CHANNEL_PREFIX,
  USER_CHANNEL_PREFIX,
  parseFanoutMessage,
  redisUrl,
  tableChannel,
  userChannel,
  type FanoutMessage,
  type FanoutTarget,
  type RedisBus
} from "./pubsub.js";
export {
  createRoomStateStore,
  TABLE_STATE_PREFIX,
  USER_ROOMS_PREFIX,
  USER_ROOMS_TTL_SECONDS,
  tableStateKey,
  userRoomsKey,
  type RoomStateStore,
  type TableSnapshot
} from "./state.js";
