import { pathToFileURL } from "node:url";
import { GAME_CODES, health, type GameCode } from "@casino/shared";
import { gameConfigHotReload } from "./game-config.js";
import { LottoPeriodBook, startLottoCron, type CronHandle } from "./lotto.js";

export const serviceName = "game-workers";

export const workerGroups = {
  house: ["tai-xiu", "baccarat", "xoc-dia", "bau-cua"],
  pvp: ["poker", "tien-len", "ba-cay"],
  slot: ["slot"],
  lotto: ["lo-de"]
} as const satisfies Record<string, readonly GameCode[]>;

export const lottoBook = new LottoPeriodBook();

let lottoCron: CronHandle | undefined;

export function getHealth() {
  return health(serviceName);
}

export function gamesForWorker(group: keyof typeof workerGroups): readonly GameCode[] {
  return workerGroups[group];
}

export function isGameCode(value: string): value is GameCode {
  return (GAME_CODES as readonly string[]).includes(value);
}

/** Starts the Lô Đề open/cut-off cron for this process. */
export function startGameWorkers(): CronHandle {
  if (!lottoCron) {
    lottoCron = startLottoCron(lottoBook);
  }
  return lottoCron;
}

export function stopGameWorkers(): void {
  lottoCron?.stop();
  lottoCron = undefined;
  void gameConfigHotReload.stop();
}

export async function startGameConfigHotReload(
  redisUrl: string | undefined = process.env.REDIS_URL
): Promise<void> {
  if (!redisUrl) return;
  await gameConfigHotReload.start(redisUrl);
}

export { GameConfigHotReload, gameConfigHotReload } from "./game-config.js";

function isProcessEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (isProcessEntry()) {
  startGameWorkers();
  void startGameConfigHotReload();
  console.log("game-workers lotto cron started");
}
