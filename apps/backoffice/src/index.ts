import { health } from "@casino/shared";

export const serviceName = "backoffice";

export function getHealth() {
  return health(serviceName);
}
