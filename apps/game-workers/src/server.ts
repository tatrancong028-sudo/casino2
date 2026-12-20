import { requireEnv } from "@casino/shared";
import { createTaiXiuHttpServer } from "./tai-xiu-http.js";

const port = Number(process.env.GAME_WORKERS_PORT ?? 3003);
const server = createTaiXiuHttpServer();

server.listen(port, () => {
  requireEnv("DATABASE_URL", "postgres://casino:casino@localhost:5432/casino");
  console.log(`game-workers tai-xiu listening on ${port}`);
});
