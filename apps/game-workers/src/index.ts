import { GAME_CODES, health, type GameCode } from "@casino/shared";

export const serviceName = "game-workers";

export const workerGroups = {
  house: ["tai-xiu", "baccarat", "xoc-dia", "bau-cua"],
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

export { RoomError } from "./errors.js";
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
