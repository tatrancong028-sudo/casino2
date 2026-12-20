export const workerName = "slot";
export const games = ["slot"] as const;

export {
  LINE_COUNT,
  MAX_TOTAL_BET,
  MIN_TOTAL_BET,
  PAYLINES,
  PAYTABLE,
  REEL_COUNT,
  REEL_STRIPS,
  ROW_COUNT,
  SLOT_SYMBOLS,
  STAKE_STEP,
  STRIP_LENGTH,
  buildMatrix,
  drawStops,
  evaluateLine,
  evaluatePaylines,
  generateMatrix,
  isSlotSymbol,
  lineBetFromTotal,
  spinLines,
  symbolsOnLine,
  windowFromStop,
  type LineWin,
  type PaylineResult,
  type SlotMatrix,
  type SlotSpin,
  type SlotSymbol
} from "./slot/math.js";

export {
  BONUS_PRIZE_MULTIPLES,
  BONUS_TRIGGER_COUNT,
  FREE_SPIN_CAP,
  FREE_SPIN_MULTIPLIER,
  PAID_SPIN_MULTIPLIER,
  SCATTER_AWARDS,
  SCATTER_TRIGGER_COUNT,
  bonusPrizeXu,
  countSymbol,
  drawBonusPickIndex,
  evaluateFeatures,
  featureMultiplier,
  remainingAfterAward,
  scatterAwardFor,
  type FeatureSpinResult,
  type ScatterAward
} from "./slot/features.js";

export {
  SlotFeatureError,
  SlotFeatureSession,
  type BonusResolveInput,
  type FreeSpinInput,
  type PaidSpinInput,
  type SlotBonusPlay,
  type SlotFeaturePlay
} from "./slot/session.js";

export {
  DEFAULT_PAID_SPINS,
  DEFAULT_TOTAL_BET,
  DESIGNED_GAME_RTP,
  DESIGNED_JACKPOT_RTP,
  DESIGNED_RTP,
  RTP_TOLERANCE,
  csprngDraw,
  formatSlotRtpReport,
  playPaidRound,
  seededDraw,
  simulateSlotRtp,
  type RoundWin,
  type SimulateOptions,
  type SlotDraw,
  type SlotRtpReport
} from "./slot/simulate.js";

export {
  DurableSlotFeatureStore,
  MemorySlotFeatureStore,
  PgSlotFeatureStore,
  RedisSlotFeatureStore,
  cloneFeatureState,
  createSlotFeatureStore,
  redisFeatureKey,
  seriesStillOpen,
  type PendingBonus,
  type SlotFeatureState,
  type SlotFeatureStore
} from "./slot/store.js";
