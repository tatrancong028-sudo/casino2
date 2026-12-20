import { health } from "@casino/shared";

export const serviceName = "event";

export function getHealth() {
  return health(serviceName);
}
