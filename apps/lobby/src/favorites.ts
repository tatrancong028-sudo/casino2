import type { GameCode } from "@casino/shared/games";
import { GAME_CODES } from "@casino/shared/games";

export const FAVORITES_KEY = "casino.lobby.favorites";

export type FavoriteStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function readFavorites(store: FavoriteStore): GameCode[] {
  const raw = store.getItem(FAVORITES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is GameCode => typeof item === "string" && (GAME_CODES as readonly string[]).includes(item));
  } catch {
    return [];
  }
}

export function writeFavorites(store: FavoriteStore, favorites: readonly GameCode[]): void {
  store.setItem(FAVORITES_KEY, JSON.stringify([...new Set(favorites)]));
}

export function toggleFavorite(favorites: readonly GameCode[], gameId: GameCode): GameCode[] {
  return favorites.includes(gameId) ? favorites.filter((id) => id !== gameId) : [...favorites, gameId];
}

export function filterFavoriteGames<T extends { id: GameCode }>(games: readonly T[], favorites: readonly GameCode[]): T[] {
  const set = new Set(favorites);
  return games.filter((game) => set.has(game.id));
}
