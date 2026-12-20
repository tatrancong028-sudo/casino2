export const COIN_UNIT = "xu" as const;

export const ACCOUNT_TYPES = [
  "AVAILABLE",
  "LOCKED",
  "FEE",
  "JACKPOT",
  "HOUSE",
  "ISSUANCE"
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const GAME_CODES = [
  "tai-xiu",
  "slot",
  "baccarat",
  "poker",
  "tien-len",
  "ba-cay",
  "xoc-dia",
  "lo-de",
  "bau-cua"
] as const;

export type GameCode = (typeof GAME_CODES)[number];

export type HealthStatus = {
  status: "ok";
  service: string;
};

export function health(service: string): HealthStatus {
  return { status: "ok", service };
}

export {
  csprngBytes,
  csprngHex,
  csprngInt,
  csprngIntInclusive
} from "./csprng.js";

export {
  DEFAULT_GAME_FEES,
  DEFAULT_GAME_LIMITS,
  DEFAULT_GAME_PAYOUTS,
  GAME_CONFIG_REDIS_PREFIX,
  GAME_CONFIG_RELOAD_CHANNEL,
  defaultGameRuntimeConfig,
  gameConfigRedisKey,
  type GameConfigFees,
  type GameConfigLimits,
  type GameConfigPayouts,
  type GameConfigReloadMessage,
  type GameRuntimeConfig
} from "./game-config.js";

export {
  FairRound,
  SERVER_SEED_BYTES,
  SERVER_SEED_HASH_ALGO,
  fairDigestHex,
  fairHmac,
  fairInt,
  hashServerSeed,
  hashesEqual,
  verifyFairInt,
  verifyFairRound,
  type FairCommitment,
  type FairReveal,
  type FairRoundPublic,
  type FairVerifyInput,
  type FairVerifyResult
} from "./provably-fair.js";
