export const workerName = "pvp";
export const games = ["poker", "tien-len", "ba-cay"] as const;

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
