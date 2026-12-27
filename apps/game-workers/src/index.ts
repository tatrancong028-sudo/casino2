import { pathToFileURL } from "node:url";
import {
  GAME_CODES,
  LottoResultBook,
  PgLottoResultStore,
  health,
  type GameCode,
  type LottoResultStore
} from "@casino/shared";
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

let lottoResults: LottoResultStore = new LottoResultBook();
let lottoCron: CronHandle | undefined;
let pgResults: PgLottoResultStore | undefined;

export function getHealth() {
  return health(serviceName);
}

export function gamesForWorker(group: keyof typeof workerGroups): readonly GameCode[] {
  return workerGroups[group];
}

export function isGameCode(value: string): value is GameCode {
  return (GAME_CODES as readonly string[]).includes(value);
}

export function getLottoResults(): LottoResultStore {
  return lottoResults;
}

function resultsFromEnv(env: NodeJS.ProcessEnv = process.env): LottoResultStore {
  if (env.DATABASE_URL) {
    pgResults = PgLottoResultStore.fromEnv(env);
    return pgResults;
  }
  return new LottoResultBook();
}

/** Starts the Lô Đề open/cut-off cron and fast-draw CSPRNG for this process. */
export function startGameWorkers(env: NodeJS.ProcessEnv = process.env): CronHandle {
  if (!lottoCron) {
    lottoResults = resultsFromEnv(env);
    lottoCron = startLottoCron(lottoBook, 1000, () => new Date(), lottoResults);
  }
  return lottoCron;
}

export function stopGameWorkers(): void {
  lottoCron?.stop();
  lottoCron = undefined;
  if (pgResults) {
    void pgResults.close();
    pgResults = undefined;
  }
  lottoResults = new LottoResultBook();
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
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to persist lotto results");
  }
  startGameWorkers();
  void startGameConfigHotReload();
  console.log("game-workers lotto cron started");
}
