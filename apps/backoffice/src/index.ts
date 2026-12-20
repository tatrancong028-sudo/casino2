import { health } from "@casino/shared";

export const serviceName = "backoffice";

export function getHealth() {
  return health(serviceName);
}

export { ADMIN_ROLES, hasPermission, permissionsFor } from "./rbac.js";
export { AuditLog, withAudit } from "./audit.js";
export { AdminStore } from "./store.js";
export { assertInternalBindHost, adminBindFromEnv } from "./bind.js";
export { createAdminServer, listenAdminServer, ADMIN_PATH_PREFIX } from "./admin-api.js";
export { tryServeBackofficeUi } from "./ui.js";
export { PgPlayerDirectory } from "./players.js";
export { PgGameConfig, RedisGameConfigPublisher } from "./game-config.js";
