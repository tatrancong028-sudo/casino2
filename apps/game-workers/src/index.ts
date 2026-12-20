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

export {
  createHouseWorkerSession,
  games as houseGames,
  workerName as houseWorkerName,
  type HouseWorkerSession
} from "./house.js";
export {
  TABLE_CHANNEL_PREFIX,
  createSessionBroadcaster,
  redisUrl,
  sessionPhaseFanout,
  tableChannel,
  taiXiuSnapshotFanout,
  type SessionBroadcaster,
  type SessionPhaseFanout,
  type SessionPhasePayload,
  type TaiXiuSnapshotFanout,
  type TaiXiuSnapshotPayload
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
  TAI_XIU_DICE_COUNT,
  TAI_XIU_DIE_MAX,
  TAI_XIU_DIE_MIN,
  classifyTaiXiu,
  commitTaiXiuRoll,
  csprngTaiXiuEntropy,
  isTaiXiuBao,
  isTaiXiuDie,
  rollTaiXiuDice,
  taiXiuOutcomeHash,
  taiXiuSum,
  verifyTaiXiuFair,
  type TaiXiuDice,
  type TaiXiuEntropy,
  type TaiXiuFairVerifyInput,
  type TaiXiuResult,
  type TaiXiuRoll
} from "./tai-xiu-dice.js";
export {
  DEFAULT_TAI_XIU_DURATIONS,
  TAI_XIU_BALANCING_MS,
  TAI_XIU_BETTING_MS,
  TAI_XIU_PHASES,
  TAI_XIU_PHASE_MS,
  TAI_XIU_REVEAL_MS,
  TAI_XIU_ROUND_MS,
  TaiXiuSessionFsm,
  createTaiXiuSessionFsm,
  resolveTaiXiuDurations,
  taiXiuPhaseOf,
  type TaiXiuDurations,
  type TaiXiuPhase,
  type TaiXiuPublicFair,
  type TaiXiuReveal,
  type TaiXiuSessionOptions,
  type TaiXiuSnapshot
} from "./tai-xiu-fsm.js";
export {
  TAI_XIU_SIDES,
  balanceTaiXiuBets,
  isTaiXiuBetSide,
  type TaiXiuBalanceBet,
  type TaiXiuBalanceLine,
  type TaiXiuBalanceResult,
  type TaiXiuBetSide
} from "./tai-xiu-balance.js";
export {
  TAI_XIU_MAX_BET_PER_USER,
  TAI_XIU_MIN_BET,
  TAI_XIU_STAKE_STEP,
  TaiXiuBetError,
  TaiXiuTable,
  TaiXiuTableBook,
  getTaiXiuTableBook,
  resetTaiXiuTableBook,
  type TaiXiuLiveBet,
  type TaiXiuPlaceBetInput,
  type TaiXiuPlaceBetResult,
  type TaiXiuPublicBet,
  type TaiXiuTableOptions,
  type TaiXiuTablePublisher,
  type TaiXiuTableSnapshot
} from "./tai-xiu-bets.js";
export {
  createTaiXiuHttpServer,
  gameWorkersUrl,
  publicTaiXiuPayload,
  type TaiXiuHttpOptions
} from "./tai-xiu-http.js";
