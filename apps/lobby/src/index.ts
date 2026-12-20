import { health } from "@casino/shared";

export const serviceName = "lobby";

export function getHealth() {
  return health(serviceName);
}

export { LOBBY_EVENTS, LOBBY_GAMES, assertNineGames, gameById, stakeLabel } from "./catalog.js";
export { filterFavoriteGames, readFavorites, toggleFavorite, writeFavorites } from "./favorites.js";
export {
  gameOnlineLabel,
  headerOnlineLabel,
  loadingOnlineState,
  parseLobbyStats,
  readyOnlineState,
  unavailableOnlineState
} from "./online.js";
export { sessionFromAuthResponse } from "./session.js";
export { createLobbyServer, lobbyPort } from "./server.js";
