import { createPvpWorker } from "./worker.js";

const worker = createPvpWorker();

await worker.start();
console.log(`game-workers pvp room manager running, sweep every ${worker.sweepIntervalMs}ms`);

async function stop(signal: string) {
  console.log(`game-workers shutting down on ${signal}`);
  await worker.stop();
  process.exit(0);
}

process.on("SIGINT", () => {
  void stop("SIGINT");
});
process.on("SIGTERM", () => {
  void stop("SIGTERM");
});
