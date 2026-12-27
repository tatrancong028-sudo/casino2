/** Redis key and channel for published game config hot-reload. */
export const GAME_CONFIG_REDIS_PREFIX = "game:config:";
export const GAME_CONFIG_RELOAD_CHANNEL = "game:config:reload";

export type GameConfigLimits = {
  minStakeXu: number;
  maxStakeXu: number;
};

export type GameConfigFees = {
  /** House fee or rake in basis points of virtual xu stake. 100 = 1%. */
  feeBps: number;
};

export type GameConfigPayouts = {
  /**
   * Payout / reward rate in basis points of virtual xu stake.
   * 10000 = 1:1 (profit equal to stake). Virtual xu only.
   */
  rewardBps: number;
};

export type GameRuntimeConfig = {
  gameCode: string;
  version: number;
  enabled: boolean;
  maintenance: boolean;
  limits: GameConfigLimits;
  fees: GameConfigFees;
  payouts: GameConfigPayouts;
  unit: "xu";
  publishedAt: string | null;
};

export type GameConfigReloadMessage = {
  gameCode: string;
  version: number;
};

export const DEFAULT_GAME_LIMITS: GameConfigLimits = {
  minStakeXu: 1,
  maxStakeXu: 100_000
};

export const DEFAULT_GAME_FEES: GameConfigFees = {
  feeBps: 0
};

export const DEFAULT_GAME_PAYOUTS: GameConfigPayouts = {
  rewardBps: 10_000
};

export function gameConfigRedisKey(gameCode: string): string {
  return `${GAME_CONFIG_REDIS_PREFIX}${gameCode}`;
}

export function defaultGameRuntimeConfig(gameCode: string, version = 1): GameRuntimeConfig {
  return {
    gameCode,
    version,
    enabled: true,
    maintenance: false,
    limits: { ...DEFAULT_GAME_LIMITS },
    fees: { ...DEFAULT_GAME_FEES },
    payouts: { ...DEFAULT_GAME_PAYOUTS },
    unit: "xu",
    publishedAt: null
  };
}
