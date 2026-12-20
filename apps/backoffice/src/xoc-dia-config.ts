import { health } from "@casino/shared";

/** P0 Xóc Đĩa limits from docs/games/xoc-dia.md. Virtual xu only. */
export type XocDiaGameConfig = {
  minBet: number;
  stakeStep: number;
  userMaxEvenOdd: number;
  userMaxThreeOne: number;
  userMaxFourSame: number;
  tableMaxFourRed: number;
  tableMaxFourWhite: number;
};

export const XOC_DIA_GAME_CONFIG_DEFAULTS: XocDiaGameConfig = {
  minBet: 10,
  stakeStep: 10,
  userMaxEvenOdd: 100_000,
  userMaxThreeOne: 20_000,
  userMaxFourSame: 5_000,
  tableMaxFourRed: 20_000,
  tableMaxFourWhite: 20_000
};

let current: XocDiaGameConfig = { ...XOC_DIA_GAME_CONFIG_DEFAULTS };

function requirePositiveInt(name: keyof XocDiaGameConfig, value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

export function getXocDiaGameConfig(): XocDiaGameConfig {
  return { ...current };
}

/** Backoffice write of the live Xóc Đĩa limits. Betting reads this snapshot. */
export function setXocDiaGameConfig(patch: Partial<XocDiaGameConfig>): XocDiaGameConfig {
  const next: XocDiaGameConfig = { ...current };
  for (const key of Object.keys(XOC_DIA_GAME_CONFIG_DEFAULTS) as Array<keyof XocDiaGameConfig>) {
    if (patch[key] !== undefined) {
      next[key] = requirePositiveInt(key, patch[key]);
    }
  }
  if (next.minBet % next.stakeStep !== 0) {
    throw new Error("minBet must be a multiple of stakeStep");
  }
  current = next;
  return getXocDiaGameConfig();
}

export function resetXocDiaGameConfig(): XocDiaGameConfig {
  current = { ...XOC_DIA_GAME_CONFIG_DEFAULTS };
  return getXocDiaGameConfig();
}

export function backofficeHealth() {
  return health("backoffice");
}
