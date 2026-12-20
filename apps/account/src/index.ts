import { health } from "@casino/shared";

export const serviceName = "account";

export function getHealth() {
  return health(serviceName);
}
