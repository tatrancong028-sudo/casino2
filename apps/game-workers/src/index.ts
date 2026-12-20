import { pathToFileURL } from "node:url";
import { GAME_CODES, health, type GameCode } from "@casino/shared";
import { LottoPeriodBook, startLottoCron, type CronHandle } from "./lotto.js";

export {
  BaccaratShoeManager,
  baccaratBurnValue,
  baccaratCardValue,
  baccaratHandScore,
  bankerDrawsThirdCard,
  playBaccaratHand,
  playerDrawsThirdCard,
  resolveBaccaratHand
} from "./baccarat.js";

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
