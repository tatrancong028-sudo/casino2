import { GAME_CODES, type GameCode } from "@casino/shared/games";

export type OnlineStatus = "loading" | "ready" | "unavailable";

export type LobbyOnlineState = {
  status: OnlineStatus;
  online: number | null;
  games: Record<GameCode, number | null>;
  message: string;
};

export type LobbyStatsPayload = {
  online: number;
  connections?: number;
  games?: Partial<Record<GameCode, number>>;
};

function emptyGameCounts(): Record<GameCode, number | null> {
  return Object.fromEntries(GAME_CODES.map((code) => [code, null])) as Record<GameCode, number | null>;
}

export function loadingOnlineState(): LobbyOnlineState {
  return {
    status: "loading",
    online: null,
    games: emptyGameCounts(),
    message: "Đang tải số người online…"
  };
}

export function unavailableOnlineState(message: string): LobbyOnlineState {
  return {
    status: "unavailable",
    online: null,
    games: emptyGameCounts(),
    message
  };
}

function asCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
  return value;
}

export function parseLobbyStats(payload: unknown): LobbyStatsPayload | null {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as { online?: unknown; connections?: unknown; games?: unknown; lobby?: unknown };
  const source =
    record.lobby && typeof record.lobby === "object" && !Array.isArray(record.lobby)
      ? (record.lobby as { online?: unknown; connections?: unknown; games?: unknown })
      : record;
  const online = asCount(source.online);
  if (online === null) return null;
  const games: Partial<Record<GameCode, number>> = {};
  if (source.games && typeof source.games === "object" && !Array.isArray(source.games)) {
    const rawGames = source.games as Record<string, unknown>;
    for (const code of GAME_CODES) {
      const count = asCount(rawGames[code]);
      if (count !== null) games[code] = count;
    }
  }
  const connections = asCount(source.connections) ?? undefined;
  return connections === undefined ? { online, games } : { online, connections, games };
}

export function readyOnlineState(stats: LobbyStatsPayload): LobbyOnlineState {
  const games = emptyGameCounts();
  for (const code of GAME_CODES) {
    games[code] = stats.games?.[code] ?? 0;
  }
  return {
    status: "ready",
    online: stats.online,
    games,
    message: `${stats.online} đang online`
  };
}

export function gameOnlineLabel(state: LobbyOnlineState, gameId: GameCode): string {
  if (state.status === "loading") return "Đang tải";
  if (state.status !== "ready") return "Chưa có số liệu";
  const count = state.games[gameId];
  if (count === null) return "Chưa có số liệu";
  return `${count} online`;
}

export function headerOnlineLabel(state: LobbyOnlineState): string {
  if (state.status === "ready" && state.online !== null) return `${state.online} đang online`;
  return state.message;
}
