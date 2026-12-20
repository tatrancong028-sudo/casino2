import { listenAdminServer } from "./admin-api.js";
import { AdminStore } from "./store.js";

const token = process.env.ADMIN_INTERNAL_TOKEN;
if (!token) {
  throw new Error("ADMIN_INTERNAL_TOKEN is required to start the admin API");
}

const store = AdminStore.fromEnv();
await store.hydrateRolesFromDb();
const server = await listenAdminServer(store, token);
console.log("backoffice admin API listening", server.address());
