import { health } from "@casino/shared";

export const serviceName = "ws-gateway";

export function getHealth() {
  return health(serviceName);
}
