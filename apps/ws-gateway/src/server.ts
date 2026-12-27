import { createWsGateway } from "./gateway.js";
import { getBauCuaLiveTables } from "@casino/game-workers";
import { createPool } from "@casino/shared";

const pool = createPool();
await getBauCuaLiveTables(pool);
const gateway = createWsGateway({ pool });
const port = Number(process.env.WS_PORT ?? 3001);

await gateway.listen(port);
console.log(`ws-gateway listening on ${port}`);

async function stop(signal: string) {
  console.log(`ws-gateway shutting down on ${signal}`);
  await gateway.shutdown();
  process.exit(0);
}

process.on("SIGINT", () => {
  void stop("SIGINT");
});
process.on("SIGTERM", () => {
  void stop("SIGTERM");
});
