import { health } from "@casino/shared";

export const serviceName = "lobby";

export function getHealth() {
  return health(serviceName);
}
