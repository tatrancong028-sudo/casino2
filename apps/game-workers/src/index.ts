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

export { BankerError, RoomError } from "./errors.js";
export {
  BANKER_MIN_STAKE_MULTIPLIER,
  bankerMinXu,
  createBaCayBankerManager,
  type BaCayBankerManager,
  type BaCayBankerManagerOptions,
  type BaCayBankerReason,
  type BaCayBankerState,
  type BaCayHandInput
} from "./ba-cay-banker.js";
export { PokerFsmError } from "./poker/errors.js";
export {
  blindsFromStake,
  createPokerTableFsm,
  isBettingStreet,
  isPokerStreet,
  nextClockwiseSeat,
  POKER_ACTIONS,
  POKER_STREETS,
  type PokerActionInput,
  type PokerActionType,
  type PokerBlinds,
  type PokerHandSnapshot,
  type PokerPlayerState,
  type PokerSeatView,
  type PokerStreet,
  type PokerTableFsm,
  type PokerTableFsmOptions,
  type StartPokerHandInput
} from "./poker/fsm.js";
export {
  createRoomManager,
  DEFAULT_EMPTY_TTL_MS,
  DEFAULT_IDLE_TTL_MS,
  TABLE_CHANNEL_PREFIX,
  type CreateRoomInput,
  type JoinRoomInput,
  type PvpRoom,
  type QuickJoinInput,
  type RoomManager,
  type RoomManagerOptions,
  type RoomPlayer,
  type RoomStatus,
  type SweepResult
} from "./rooms.js";
export {
  isPvpGame,
  listStakeLevels,
  PVP_GAMES,
  PVP_TABLE_SPECS,
  type PvpGameCode,
  type PvpTableSpec,
  type StakeLevel
} from "./stakes.js";
export {
  createPvpWorker,
  DEFAULT_SWEEP_INTERVAL_MS,
  type PvpWorker,
  type PvpWorkerOptions
} from "./worker.js";
export {
  createHouseWorkerSession,
  games as houseGames,
  workerName as houseWorkerName,
  type HouseWorkerSession
} from "./house.js";
export {
  BAU_CUA_FACES,
  BAU_CUA_MULTIPLIERS,
  BAU_CUA_MULTIPLIER_ROLL_MAX,
  BAU_CUA_MULTIPLIER_TABLE,
  DEFAULT_BAU_CUA_MULTIPLIER_ENABLED,
  BauCuaError,
  BauCuaSessionFsm,
  commitRoundOutcome,
  countFaces,
  createBauCuaSessionFsm,
  csprng,
  faceName,
  isBauCuaFace,
  multiplierFromRoll,
  rollDice,
  rollFace,
  rollMultiplier,
  type BauCuaConfig,
  type BauCuaDice,
  type BauCuaErrorCode,
  type BauCuaFace,
  type BauCuaFaceName,
  type BauCuaMultiplier,
  type BauCuaOutcome,
  type BauCuaPersistedSession,
  type BauCuaPublicSnapshot,
  type BauCuaRng,
  type BauCuaSessionOptions
} from "./bau-cua.js";
export {
  DEFAULT_BAU_CUA_BET_LIMITS,
  BauCuaBetError,
  BauCuaBettingTable,
  BauCuaTableRegistry,
  createBauCuaSpotPublisher,
  defaultBauCuaLedger,
  getBauCuaRegistry,
  parseBauCuaSpots,
  setBauCuaRegistry,
  spotsFanout,
  spotsPayload,
  type BauCuaBetErrorCode,
  type BauCuaBetLimits,
  type BauCuaBetResult,
  type BauCuaLedgerPort,
  type BauCuaPublicBoard,
  type BauCuaRegistryOptions,
  type BauCuaSpotPublisher,
  type BauCuaSpotTotals,
  type BauCuaSpotsFanout,
  type BauCuaSpotsPayload,
  type BauCuaTableOptions,
  type BauCuaTableRecord,
  type ParsedSpotBet
} from "./bau-cua-bets.js";
export {
  BAU_CUA_LOCK_KEY_PREFIX,
  BAU_CUA_TABLE_KEY_PREFIX,
  closeBauCuaLiveTables,
  getBauCuaLiveTables,
  memoryBauCuaTables,
  startBauCuaLiveTables,
  type BauCuaTables,
  type LiveBauCuaTables,
  type LiveBauCuaTablesOptions
} from "./bau-cua-live.js";
export {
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
