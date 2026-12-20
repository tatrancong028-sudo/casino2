export const workerName = "baccarat";
export const games = ["baccarat"] as const;

export {
  BACCARAT_NATURAL_MIN,
  BANKER_THIRD_CARD_MATRIX,
  BaccaratShoeManager,
  baccaratBurnValue,
  baccaratCardValue,
  baccaratHandScore,
  baccaratOutcome,
  bankerDrawsThirdCard,
  isBaccaratNatural,
  playBaccaratHand,
  playerDrawsThirdCard,
  resolveBaccaratHand,
  type BaccaratHandResult,
  type BaccaratOutcome,
  type BaccaratScore,
  type BaccaratShoeOptions,
  type BurnResult
} from "@casino/shared";
