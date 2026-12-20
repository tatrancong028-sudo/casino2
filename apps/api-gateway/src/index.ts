import { health } from "@casino/shared";
import {
  PUBLIC_ROUTES,
  assertPublicRouteTable,
  createPublicServer,
  isAdminPath
} from "./public-api.js";

export const serviceName = "api-gateway";

export function getHealth() {
  return health(serviceName);
}

assertPublicRouteTable(PUBLIC_ROUTES);

export { PUBLIC_ROUTES, createPublicServer, isAdminPath };
