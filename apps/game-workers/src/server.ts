import { requireEnv } from "@casino/shared";
import { createTaiXiuHttpServer } from "./tai-xiu-http.js";
import { createPvpWorker } from "./worker.js";

const worker = createPvpWorker();

await worker.start();
console.log(`game-workers pvp room manager running, sweep every ${worker.sweepIntervalMs}ms`);

const port = Number(process.env.GAME_WORKERS_PORT ?? 3003);
const server = createTaiXiuHttpServer();

server.listen(port, () => {
  requireEnv("DATABASE_URL", "postgres://casino:casino@localhost:5432/casino");
  console.log(`game-workers tai-xiu listening on ${port}`);
});

async function stop(signal: string) {
  console.log(`game-workers shutting down on ${signal}`);
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await worker.stop();
  process.exit(0);
}

process.on("SIGINT", () => {
  void stop("SIGINT");
});
process.on("SIGTERM", () => {
  void stop("SIGTERM");
});
