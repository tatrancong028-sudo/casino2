import { pathToFileURL } from "node:url";
import { GAME_CODES, health, LottoResultBook, type GameCode } from "@casino/shared";
import { LottoPeriodBook, startLottoCron, type CronHandle } from "./lotto.js";

export const serviceName = "game-workers";

export const workerGroups = {
  house: ["tai-xiu", "baccarat", "xoc-dia", "bau-cua"],
  pvp: ["poker", "tien-len", "ba-cay"],
  slot: ["slot"],
  lotto: ["lo-de"]
} as const satisfies Record<string, readonly GameCode[]>;

export const lottoBook = new LottoPeriodBook();
export const lottoResults = new LottoResultBook();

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

/** Starts the Lô Đề open/cut-off cron and fast-draw CSPRNG for this process. */
export function startGameWorkers(): CronHandle {
  if (!lottoCron) {
    lottoCron = startLottoCron(lottoBook, 1000, () => new Date(), lottoResults);
  }
  return lottoCron;
}

export function stopGameWorkers(): void {
  lottoCron?.stop();
  lottoCron = undefined;
}

function isProcessEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(entry).href;
}

if (isProcessEntry()) {
  startGameWorkers();
  console.log("game-workers lotto cron started");
}
