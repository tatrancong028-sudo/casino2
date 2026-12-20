import { health } from "@casino/shared";

export const serviceName = "api-gateway";

export function getHealth() {
  return health(serviceName);
}

export { createApiServer } from "./app.js";
export { enforceRateLimit } from "./rate-limit.js";
