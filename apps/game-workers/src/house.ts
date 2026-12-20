import {
  HOUSE_SESSION_GAMES,
  createHouseSessionFsm,
  type HouseSessionFsm,
  type HouseSessionGame
} from "./session-fsm.js";

export const workerName = "house";
export const games = HOUSE_SESSION_GAMES;

export function createHouseWorkerSession(
  game: HouseSessionGame,
  tableId: string,
  sessionId?: string
): HouseSessionFsm {
  return createHouseSessionFsm({ game, tableId, sessionId });
}
