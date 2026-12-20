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
