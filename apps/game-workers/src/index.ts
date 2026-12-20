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
