import { createBauCuaSessionFsm, type BauCuaSessionFsm } from "./bau-cua.js";
import {
  HOUSE_SESSION_GAMES,
  createHouseSessionFsm,
  type AbstractSessionFsm,
  type HouseSessionFsm,
  type HouseSessionGame
} from "./session-fsm.js";
import { createTaiXiuSessionFsm, type TaiXiuSessionFsm } from "./tai-xiu-fsm.js";

export const workerName = "house";
export const games = HOUSE_SESSION_GAMES;

export function createHouseWorkerSession(
  game: HouseSessionGame,
  tableId: string,
  sessionId?: string
): HouseSessionFsm | BauCuaSessionFsm | TaiXiuSessionFsm {
  if (game === "bau-cua") {
    return createBauCuaSessionFsm({ tableId, sessionId });
  }
  if (game === "tai-xiu") {
    return createTaiXiuSessionFsm({ tableId, sessionId });
  }
  return createHouseSessionFsm({ game, tableId, sessionId });
}

export type HouseWorkerSession = AbstractSessionFsm;
