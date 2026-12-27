import { createApiServer } from "./app.js";
import { getBauCuaLiveTables } from "@casino/game-workers";
import { createPool } from "@casino/shared";

const port = Number(process.env.API_PORT ?? 3000);
const pool = createPool();
await getBauCuaLiveTables(pool);
const server = createApiServer(pool);

server.listen(port, () => {
  console.log(`api-gateway listening on ${port}`);
});
