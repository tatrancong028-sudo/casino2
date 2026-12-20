import { PgLottoResultStore } from "@casino/shared";
import { listenAdminServer } from "./admin-api.js";
import { LottoAdminService } from "./lotto-admin.js";
import { AdminStore } from "./store.js";

const token = process.env.ADMIN_INTERNAL_TOKEN;
if (!token) {
  throw new Error("ADMIN_INTERNAL_TOKEN is required to start the admin API");
}

const store = await AdminStore.fromEnv();
const results = PgLottoResultStore.fromEnv();
const lotto = new LottoAdminService(store, results);
const server = await listenAdminServer(store, token, process.env, lotto);
console.log("backoffice admin API listening", server.address());
