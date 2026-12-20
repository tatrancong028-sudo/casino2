import { health } from "@casino/shared";

export const serviceName = "ws-gateway";

export function getHealth() {
  return health(serviceName);
}

export { extractAccessToken } from "./auth.js";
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
