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

export {
  BACCARAT_CUT_REMAINING,
  BACCARAT_SHOE_DECKS,
  DECK_36_SIZE,
  DECK_52_SIZE,
  Deck,
  RANKS_36,
  RANKS_52,
  Shoe,
  SUIT_CODES,
  SUITS,
  createDeck36,
  createDeck52,
  createShoeCards,
  fisherYatesShuffle,
  type Card,
  type DeckKind,
  type RandomInt,
  type Rank,
  type Rank36,
  type Rank52,
  type ShoeOptions,
  type Suit
} from "./deck.js";

export {
  POKER_HAND_RANKS,
  POKER_HAND_RANK_VALUE,
  comparePokerHands,
  compareSevenCardHands,
  evaluateSevenCardHand,
  type PokerHand,
  type PokerHandRank
} from "./poker-eval.js";

export {
  POKER_MAX_PLAYERS,
  POKER_MIN_PLAYERS,
  buildPokerPots,
  seatsLeftOfDealer,
  settlePokerPots,
  splitPotAmount,
  type PokerPotAward,
  type PokerPotBuild,
  type PokerPotKind,
  type PokerPotLayer,
  type PokerPotPlayer,
  type PokerRefund,
  type PokerSettlement
} from "./poker-pots.js";

export {
  BA_CAY_SUIT_LABELS,
  BA_CAY_SUIT_ORDER,
  BaCayScoreError,
  baCayCardKey,
  baCayHandBeats,
  baCayPointValue,
  compareBaCayCards,
  compareBaCayHands,
  isBaCayCard,
  isBaCayRank,
  scoreBaCayHand,
  type BaCayCard,
  type BaCayHandScore
} from "./ba-cay.js";

export {
  COMBO_KINDS,
  TIEN_LEN_RANKS,
  TIEN_LEN_SUITS,
  comboBeats,
  compareCombos,
  compareTienLenCards,
  identifyCombo,
  sortTienLenCards,
  tienLenCard,
  tienLenCardByCode,
  tienLenCardsByCode,
  type ComboKind,
  type TienLenCombo
} from "./tien-len-combos.js";

export {
  INSTANT_WIN_KINDS,
  checkInstantWinsAfterDeal,
  chopMultiplier,
  detectInstantWin,
  evaluatePlay,
  recordChop,
  scoreInstantWinLoser,
  scoreLoser,
  scoreThoiHang,
  scoreThoiHeo,
  settleChopChain,
  type ChopChain,
  type ChopLink,
  type ChopSettlement,
  type EvaluatedPlay,
  type HangPenalty,
  type HangPenaltyKind,
  type HeoPenalty,
  type InstantWin,
  type InstantWinHand,
  type InstantWinKind,
  type InstantWinLoserScore,
  type InstantWinResult,
  type LoserScore,
  type PlayKind
} from "./tien-len-rules.js";
