import { GAME_CODES, health, type GameCode } from "@casino/shared";
import { games as houseGames } from "./house.js";

export const serviceName = "game-workers";

export const workerGroups = {
  house: houseGames,
  pvp: ["poker", "tien-len", "ba-cay"],
  slot: ["slot"],
  lotto: ["lo-de"]
} as const satisfies Record<string, readonly GameCode[]>;

export function getHealth() {
  return health(serviceName);
}

export function gamesForWorker(group: keyof typeof workerGroups): readonly GameCode[] {
  return workerGroups[group];
}

export function isGameCode(value: string): value is GameCode {
  return (GAME_CODES as readonly string[]).includes(value);
}

export { createHouseWorkerSession, games as houseGames, workerName as houseWorkerName } from "./house.js";
export {
  TABLE_CHANNEL_PREFIX,
  createSessionBroadcaster,
  redisUrl,
  sessionPhaseFanout,
  tableChannel,
  type SessionBroadcaster,
  type SessionPhaseFanout,
  type SessionPhasePayload
} from "./session-broadcast.js";
export {
  HOUSE_SESSION_GAMES,
  SESSION_PHASES,
  AbstractSessionFsm,
  HouseSessionFsm,
  SessionFsmError,
  createHouseSessionFsm,
  createHouseSessionFsms,
  isHouseSessionGame,
  isLegalTransition,
  isSessionPhase,
  legalNextPhase,
  type HouseSessionGame,
  type SessionFsmErrorCode,
  type SessionFsmOptions,
  type SessionPhase,
  type SessionSnapshot,
  type SessionTransition
} from "./session-fsm.js";
export {
  SERVER_SEED_BYTES,
  SERVER_SEED_HASH_ALGO,
  XOC_DIA_COIN_COUNT,
  XOC_DIA_FACES,
  XocDiaFairRound,
  classifyCoins,
  coinsEqual,
  csprngBytes,
  csprngCoin,
  csprngHex,
  csprngInt,
  drawFourCoins,
  fairHmac,
  fairInt,
  generateFourCoinsCsprng,
  hashServerSeed,
  hashesEqual,
  verifyXocDiaRound,
  type XocDiaCoins,
  type XocDiaFace,
  type XocDiaFairCommitment,
  type XocDiaFairReveal,
  type XocDiaFairVerifyInput,
  type XocDiaFairVerifyResult,
  type XocDiaOutcome
} from "./xoc-dia/coins.js";
export {
  XOC_DIA_HOUSE_PHASE,
  XOC_DIA_PHASES,
  XOC_DIA_PHASE_MS,
  XOC_DIA_SESSION_MS,
  XocDiaFsmError,
  XocDiaSessionFsm,
  createXocDiaSessionFsm,
  isLegalXocDiaTransition,
  isXocDiaPhase,
  legalNextXocDiaPhase,
  xocDiaPhaseAtElapsed,
  type XocDiaFsmErrorCode,
  type XocDiaFsmOptions,
  type XocDiaPhase,
  type XocDiaPublicResult,
  type XocDiaSnapshot,
  type XocDiaTransition
} from "./xoc-dia/fsm.js";
export {
  XOC_DIA_DOORS,
  XOC_DIA_ONE_TO_TWELVE_DOORS,
  XocDiaBetError,
  advanceXocDiaTable,
  bindXocDiaLedger,
  closeXocDiaPublisher,
  createXocDiaTable,
  doubleXocDiaBets,
  emptyDoorTotals,
  getOrCreateXocDiaTable,
  getXocDiaTable,
  isXocDiaDoor,
  placeXocDiaBet,
  publicXocDiaSnapshot,
  publishPublicXocDiaSnapshot,
  rebetXocDia,
  resetXocDiaTables,
  serializePublicXocDiaSnapshot,
  startXocDiaBetting,
  xocDiaPlayerBets,
  type AcceptedBet,
  type DoorTotals,
  type MultiBetResult,
  type PlaceBetInput,
  type PlaceBetResult,
  type RejectedDoor,
  type XocDiaBetErrorCode,
  type XocDiaDoor,
  type XocDiaPublicTableSnapshot
} from "./xoc-dia/betting.js";
