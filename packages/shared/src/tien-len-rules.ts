import type { Card, Rank, Suit } from "./deck.js";
import {
  TIEN_LEN_RANKS,
  compareCombos,
  compareTienLenCards,
  identifyCombo,
  sortTienLenCards,
  type ComboKind,
  type TienLenCombo
} from "./tien-len-combos.js";

/** Instant-win ranks, 1 strongest. Spec section 7. */
export const INSTANT_WIN_KINDS = [
  "dragon_flush",
  "dragon",
  "six_pairs",
  "five_pairs",
  "four_twos",
  "same_color",
  "four_threes_kind",
  "four_threes"
] as const;

export type InstantWinKind = (typeof INSTANT_WIN_KINDS)[number];

export type InstantWin = {
  readonly kind: InstantWinKind;
  /** 1 = Sảnh rồng đồng hoa … 8 = Tứ quý 3. */
  readonly rank: number;
  readonly highestCard: Card;
};

export type InstantWinHand = {
  readonly playerId: string;
  readonly cards: readonly Card[];
};

export type InstantWinResult = {
  readonly winnerId: string;
  readonly instantWin: InstantWin;
};

export type PlayKind = "lead" | "follow" | "chop";

export type EvaluatedPlay = {
  readonly combo: TienLenCombo;
  readonly kind: PlayKind;
};

export type ChopLink = {
  readonly chopped: TienLenCombo;
  readonly chop: TienLenCombo;
  /** Coefficient from spec 5.3, before multiplying by `M`. */
  readonly multiplier: number;
};

export type ChopChain = {
  readonly starterPlayerId: string;
  readonly lastChopperId: string;
  readonly currentCombo: TienLenCombo;
  readonly links: readonly ChopLink[];
};

export type ChopSettlement = {
  readonly payerId: string;
  readonly payeeId: string;
  readonly multiplier: number;
  readonly amount: number;
};

export type HangPenaltyKind =
  | "four_pairs"
  | "three_pairs"
  | "four"
  | "three"
  | "pair";

export type HangPenalty = {
  readonly kind: HangPenaltyKind;
  readonly cards: readonly Card[];
  readonly multiplier: number;
};

export type HeoPenalty = {
  readonly card: Card;
  readonly multiplier: number;
};

export type LoserScore = {
  readonly remainingCount: number;
  readonly cong: boolean;
  readonly cardPenaltyMultiplier: number;
  readonly heoPenalties: readonly HeoPenalty[];
  readonly hangPenalties: readonly HangPenalty[];
  readonly heoMultiplier: number;
  readonly hangMultiplier: number;
  readonly totalMultiplier: number;
  readonly amount: number;
};

export type InstantWinLoserScore = {
  readonly heoPenalties: readonly HeoPenalty[];
  readonly hangPenalties: readonly HangPenalty[];
  readonly heoMultiplier: number;
  readonly hangMultiplier: number;
  readonly totalMultiplier: number;
  readonly amount: number;
};

const HEO_RANK: Rank = "2";
const THREE_RANK: Rank = "3";
const DRAGON_RANKS = TIEN_LEN_RANKS.filter((rank) => rank !== HEO_RANK);
const RED_SUITS: readonly Suit[] = ["hearts", "diamonds"];
const BLACK_SUITS: readonly Suit[] = ["spades", "clubs"];
const CHOP_KINDS: readonly ComboKind[] = ["three_pairs", "four", "four_pairs"];
const HAND_SIZE = 13;

const HANG_MULTIPLIER: Record<HangPenaltyKind, number> = {
  four_pairs: 8,
  three_pairs: 6,
  four: 4,
  three: 2,
  pair: 1
};

const RANK_VALUE = new Map<Rank, number>(
  TIEN_LEN_RANKS.map((rank, index) => [rank, index])
);

function rankValue(rank: Rank): number {
  const value = RANK_VALUE.get(rank);
  if (value === undefined) {
    throw new Error(`unknown Tiến Lên rank: ${rank}`);
  }
  return value;
}

function assertTableStake(tableStake: number): void {
  if (!Number.isInteger(tableStake) || tableStake <= 0) {
    throw new Error("table stake M must be a positive integer");
  }
}

function uniqueCards(cards: readonly Card[]): Card[] {
  if (cards.length === 0) {
    throw new Error("Tiến Lên hand cannot be empty");
  }
  const seen = new Set<string>();
  const unique: Card[] = [];
  for (const card of cards) {
    const key = `${card.rank}:${card.suit}`;
    if (seen.has(key)) {
      throw new Error(`duplicate Tiến Lên card: ${card.code}`);
    }
    seen.add(key);
    unique.push(card);
  }
  return unique;
}

function groupByRank(cards: readonly Card[]): Map<Rank, Card[]> {
  const groups = new Map<Rank, Card[]>();
  for (const card of cards) {
    const group = groups.get(card.rank);
    if (group) {
      group.push(card);
    } else {
      groups.set(card.rank, [card]);
    }
  }
  return groups;
}

function highestCard(cards: readonly Card[]): Card {
  const sorted = sortTienLenCards(cards);
  const last = sorted[sorted.length - 1];
  if (!last) {
    throw new Error("hand has no cards");
  }
  return last;
}

function isChopKind(kind: ComboKind): boolean {
  return (CHOP_KINDS as readonly string[]).includes(kind);
}

function isSingleHeo(combo: TienLenCombo): boolean {
  return combo.kind === "single" && combo.cards[0]?.rank === HEO_RANK;
}

function isPairHeo(combo: TienLenCombo): boolean {
  return combo.kind === "pair" && combo.cards[0]?.rank === HEO_RANK;
}

function heoIsBlack(card: Card): boolean {
  return card.suit === "spades" || card.suit === "clubs";
}

function pairHeoIsBlack(combo: TienLenCombo): boolean {
  return heoIsBlack(highestCard(combo.cards));
}

function comboStronger(challenger: TienLenCombo, current: TienLenCombo): boolean {
  const result = compareCombos(challenger, current);
  return result !== null && result > 0;
}

function hasDragonRanks(cards: readonly Card[]): boolean {
  const ranks = new Set(cards.map((card) => card.rank));
  return DRAGON_RANKS.every((rank) => ranks.has(rank));
}

function hasDragonFlush(cards: readonly Card[]): boolean {
  const bySuit = new Map<Suit, Set<Rank>>();
  for (const card of cards) {
    const ranks = bySuit.get(card.suit) ?? new Set<Rank>();
    ranks.add(card.rank);
    bySuit.set(card.suit, ranks);
  }
  for (const ranks of bySuit.values()) {
    if (DRAGON_RANKS.every((rank) => ranks.has(rank))) {
      return true;
    }
  }
  return false;
}

function pairCount(groups: Map<Rank, Card[]>): number {
  let pairs = 0;
  for (const group of groups.values()) {
    pairs += Math.floor(group.length / 2);
  }
  return pairs;
}

function threeOfAKindCount(groups: Map<Rank, Card[]>): number {
  let count = 0;
  for (const group of groups.values()) {
    if (group.length >= 3) {
      count += 1;
    }
  }
  return count;
}

function hasFiveConsecutivePairs(groups: Map<Rank, Card[]>): boolean {
  const pairRanks = TIEN_LEN_RANKS.filter(
    (rank) => rank !== HEO_RANK && (groups.get(rank)?.length ?? 0) >= 2
  );
  let run = 1;
  for (let i = 1; i < pairRanks.length; i += 1) {
    const prev = pairRanks[i - 1] as Rank;
    const current = pairRanks[i] as Rank;
    if (rankValue(current) === rankValue(prev) + 1) {
      run += 1;
      if (run >= 5) {
        return true;
      }
    } else {
      run = 1;
    }
  }
  return false;
}

function hasFourOfRank(groups: Map<Rank, Card[]>, rank: Rank): boolean {
  return (groups.get(rank)?.length ?? 0) === 4;
}

function isSameColor(cards: readonly Card[]): boolean {
  const suits = cards.map((card) => card.suit);
  const allRed = suits.every((suit) => RED_SUITS.includes(suit));
  const allBlack = suits.every((suit) => BLACK_SUITS.includes(suit));
  return allRed || allBlack;
}

function instantWinRank(kind: InstantWinKind): number {
  return INSTANT_WIN_KINDS.indexOf(kind) + 1;
}

/**
 * Detect the strongest tới trắng on a 13-card dealt hand.
 * Returns `null` when the hand is not an instant win.
 */
export function detectInstantWin(cards: readonly Card[]): InstantWin | null {
  const unique = uniqueCards(cards);
  if (unique.length !== HAND_SIZE) {
    throw new Error("tới trắng is checked on a 13-card dealt hand");
  }

  const groups = groupByRank(unique);
  let kind: InstantWinKind | null = null;
  if (hasDragonFlush(unique)) {
    kind = "dragon_flush";
  } else if (hasDragonRanks(unique)) {
    kind = "dragon";
  } else if (pairCount(groups) >= 6) {
    kind = "six_pairs";
  } else if (hasFiveConsecutivePairs(groups)) {
    kind = "five_pairs";
  } else if (hasFourOfRank(groups, HEO_RANK)) {
    kind = "four_twos";
  } else if (isSameColor(unique)) {
    kind = "same_color";
  } else if (threeOfAKindCount(groups) >= 4) {
    kind = "four_threes_kind";
  } else if (hasFourOfRank(groups, THREE_RANK)) {
    kind = "four_threes";
  }

  if (!kind) {
    return null;
  }
  return {
    kind,
    rank: instantWinRank(kind),
    highestCard: highestCard(unique)
  };
}

/**
 * Check tới trắng immediately after the deal.
 * Higher instant-win rank wins. Same rank: highest card on hand, suit Cơ > Rô > Chuồn > Bích.
 */
export function checkInstantWinsAfterDeal(
  hands: readonly InstantWinHand[]
): InstantWinResult | null {
  if (hands.length < 2 || hands.length > 4) {
    throw new Error("Tiến Lên deal must have 2 to 4 hands");
  }

  let winner: InstantWinResult | null = null;
  for (const hand of hands) {
    const instantWin = detectInstantWin(hand.cards);
    if (!instantWin) {
      continue;
    }
    if (!winner) {
      winner = { winnerId: hand.playerId, instantWin };
      continue;
    }
    if (instantWin.rank < winner.instantWin.rank) {
      winner = { winnerId: hand.playerId, instantWin };
      continue;
    }
    if (
      instantWin.rank === winner.instantWin.rank &&
      compareTienLenCards(instantWin.highestCard, winner.instantWin.highestCard) > 0
    ) {
      winner = { winnerId: hand.playerId, instantWin };
    }
  }
  return winner;
}

function canChop(challenger: TienLenCombo, current: TienLenCombo): boolean {
  if (!isChopKind(challenger.kind)) {
    return false;
  }
  if (isSingleHeo(current)) {
    return true;
  }
  if (isPairHeo(current)) {
    return challenger.kind === "four" || challenger.kind === "four_pairs";
  }
  if (current.kind === "three_pairs") {
    if (challenger.kind === "three_pairs") {
      return comboStronger(challenger, current);
    }
    return challenger.kind === "four" || challenger.kind === "four_pairs";
  }
  if (current.kind === "four") {
    if (challenger.kind === "four") {
      return comboStronger(challenger, current);
    }
    return challenger.kind === "four_pairs";
  }
  if (current.kind === "four_pairs") {
    return challenger.kind === "four_pairs" && comboStronger(challenger, current);
  }
  return false;
}

function canFollow(challenger: TienLenCombo, current: TienLenCombo): boolean {
  if (isChopKind(current.kind)) {
    return false;
  }
  return comboStronger(challenger, current);
}

/**
 * Legal play against the table.
 * `current` is `null` when the player may lead a new round.
 */
export function evaluatePlay(
  cards: readonly Card[],
  current: readonly Card[] | null
): EvaluatedPlay | null {
  const combo = identifyCombo(cards);
  if (!combo) {
    return null;
  }
  if (current === null) {
    return { combo, kind: "lead" };
  }
  const table = identifyCombo(current);
  if (!table) {
    return null;
  }
  if (canChop(combo, table)) {
    return { combo, kind: "chop" };
  }
  if (canFollow(combo, table)) {
    return { combo, kind: "follow" };
  }
  return null;
}

/**
 * Coefficient for one chop. Spec 5.3.
 * Returns `null` when the play is not a legal chop of `chopped`.
 */
export function chopMultiplier(
  choppedCards: readonly Card[],
  chopCards: readonly Card[]
): number | null {
  const chopped = identifyCombo(choppedCards);
  const chop = identifyCombo(chopCards);
  if (!chopped || !chop || !canChop(chop, chopped)) {
    return null;
  }

  if (isSingleHeo(chopped)) {
    const black = heoIsBlack(chopped.cards[0]!);
    if (chop.kind === "three_pairs") {
      return black ? 3 : 6;
    }
    if (chop.kind === "four") {
      return black ? 6 : 9;
    }
    return black ? 6 : 12;
  }

  if (isPairHeo(chopped)) {
    const black = pairHeoIsBlack(chopped);
    if (chop.kind === "four") {
      return black ? 9 : 12;
    }
    return black ? 12 : 15;
  }

  if (chopped.kind === "three_pairs") {
    if (chop.kind === "three_pairs") {
      return 3;
    }
    if (chop.kind === "four") {
      return 6;
    }
    return 9;
  }

  if (chopped.kind === "four") {
    if (chop.kind === "four") {
      return 6;
    }
    return 12;
  }

  return 9;
}

function requireCombo(cards: readonly Card[], label: string): TienLenCombo {
  const combo = identifyCombo(cards);
  if (!combo) {
    throw new Error(`${label} is not a legal Tiến Lên combo`);
  }
  return combo;
}

/**
 * Start a chop chain, or extend it when the table already holds a chop.
 * The starter is the player whose heo or hàng is chopped first.
 */
export function recordChop(
  chain: ChopChain | null,
  input: {
    readonly starterPlayerId: string;
    readonly chopperPlayerId: string;
    readonly choppedCards: readonly Card[];
    readonly chopCards: readonly Card[];
  }
): ChopChain {
  const chopped = requireCombo(input.choppedCards, "chopped play");
  const chop = requireCombo(input.chopCards, "chop play");
  const multiplier = chopMultiplier(input.choppedCards, input.chopCards);
  if (multiplier === null) {
    throw new Error("play is not a legal chop");
  }

  if (chain) {
    if (chain.lastChopperId !== input.starterPlayerId) {
      throw new Error("chặt chồng must chop the current last chopper");
    }
    const currentCodes = chain.currentCombo.cards.map((card) => card.code).join(" ");
    const choppedCodes = chopped.cards.map((card) => card.code).join(" ");
    if (currentCodes !== choppedCodes) {
      throw new Error("chặt chồng must chop the combo currently on the table");
    }
  }

  const link: ChopLink = { chopped, chop, multiplier };
  if (!chain) {
    return {
      starterPlayerId: input.starterPlayerId,
      lastChopperId: input.chopperPlayerId,
      currentCombo: chop,
      links: [link]
    };
  }

  return {
    starterPlayerId: chain.starterPlayerId,
    lastChopperId: input.chopperPlayerId,
    currentCombo: chop,
    links: [...chain.links, link]
  };
}

/**
 * Pay the last chopper when the chop round ends.
 * The starter pays the sum of every chop in the chain. Middle choppers get nothing.
 */
export function settleChopChain(
  chain: ChopChain,
  tableStake: number
): ChopSettlement {
  assertTableStake(tableStake);
  if (chain.links.length === 0) {
    throw new Error("chop chain has no chops");
  }
  const multiplier = chain.links.reduce((sum, link) => sum + link.multiplier, 0);
  return {
    payerId: chain.starterPlayerId,
    payeeId: chain.lastChopperId,
    multiplier,
    amount: multiplier * tableStake
  };
}

function heoPenaltyMultiplier(card: Card): number {
  return heoIsBlack(card) ? 3 : 6;
}

/** Remaining heo penalties. Spec 6.2. */
export function scoreThoiHeo(cards: readonly Card[]): HeoPenalty[] {
  return sortTienLenCards(cards)
    .filter((card) => card.rank === HEO_RANK)
    .map((card) => ({
      card,
      multiplier: heoPenaltyMultiplier(card)
    }));
}

function remainingCounts(cards: readonly Card[]): Map<Rank, number> {
  const counts = new Map<Rank, number>();
  for (const rank of TIEN_LEN_RANKS) {
    counts.set(rank, 0);
  }
  for (const card of cards) {
    counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  return counts;
}

function takeCards(
  pool: Map<string, Card[]>,
  rank: Rank,
  count: number
): Card[] {
  const available = pool.get(rank) ?? [];
  if (available.length < count) {
    throw new Error(`not enough remaining cards of rank ${rank}`);
  }
  const taken = available.splice(available.length - count, count);
  return taken;
}

function poolByRank(cards: readonly Card[]): Map<string, Card[]> {
  const pool = new Map<string, Card[]>();
  for (const card of sortTienLenCards(cards)) {
    const group = pool.get(card.rank) ?? [];
    group.push(card);
    pool.set(card.rank, group);
  }
  return pool;
}

function consecutivePairRuns(counts: Map<Rank, number>): Rank[][] {
  const runs: Rank[][] = [];
  let current: Rank[] = [];
  for (const rank of TIEN_LEN_RANKS) {
    if (rank === HEO_RANK || (counts.get(rank) ?? 0) < 2) {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      continue;
    }
    current.push(rank);
  }
  if (current.length > 0) {
    runs.push(current);
  }
  return runs;
}

function extractConsecutivePairs(
  counts: Map<Rank, number>,
  pool: Map<string, Card[]>,
  length: 3 | 4,
  kind: "three_pairs" | "four_pairs"
): HangPenalty[] {
  const found: HangPenalty[] = [];
  while (true) {
    const runs = consecutivePairRuns(counts).filter((run) => run.length >= length);
    if (runs.length === 0) {
      break;
    }
    const run = runs.reduce((best, candidate) => {
      const bestHigh = rankValue(best[best.length - 1] as Rank);
      const candidateHigh = rankValue(candidate[candidate.length - 1] as Rank);
      return candidateHigh > bestHigh ? candidate : best;
    });
    const window = run.slice(run.length - length);
    const cards: Card[] = [];
    for (const rank of window) {
      cards.push(...takeCards(pool, rank, 2));
      counts.set(rank, (counts.get(rank) ?? 0) - 2);
    }
    found.push({
      kind,
      cards: sortTienLenCards(cards),
      multiplier: HANG_MULTIPLIER[kind]
    });
  }
  return found;
}

function extractSameRank(
  counts: Map<Rank, number>,
  pool: Map<string, Card[]>,
  needed: number,
  kind: "four" | "three" | "pair"
): HangPenalty[] {
  const found: HangPenalty[] = [];
  for (const rank of TIEN_LEN_RANKS) {
    while ((counts.get(rank) ?? 0) >= needed) {
      const cards = takeCards(pool, rank, needed);
      counts.set(rank, (counts.get(rank) ?? 0) - needed);
      found.push({
        kind,
        cards: sortTienLenCards(cards),
        multiplier: HANG_MULTIPLIER[kind]
      });
    }
  }
  return found;
}

/**
 * Remaining hàng penalties, largest first, each card in at most one hàng.
 * Straights and singles are not thối hàng. Spec 6.3.
 */
export function scoreThoiHang(cards: readonly Card[]): HangPenalty[] {
  if (cards.length === 0) {
    return [];
  }
  uniqueCards(cards);
  const counts = remainingCounts(cards);
  const pool = poolByRank(cards);
  return [
    ...extractConsecutivePairs(counts, pool, 4, "four_pairs"),
    ...extractConsecutivePairs(counts, pool, 3, "three_pairs"),
    ...extractSameRank(counts, pool, 4, "four"),
    ...extractSameRank(counts, pool, 3, "three"),
    ...extractSameRank(counts, pool, 2, "pair")
  ];
}

function sumMultipliers(items: readonly { multiplier: number }[]): number {
  return items.reduce((sum, item) => sum + item.multiplier, 0);
}

/**
 * Score one losing hand: phạt lá or cóng, plus thối heo and thối hàng.
 * Cóng when the player never played a card this hand.
 */
export function scoreLoser(input: {
  readonly remaining: readonly Card[];
  readonly playedCount: number;
  readonly tableStake: number;
}): LoserScore {
  assertTableStake(input.tableStake);
  if (!Number.isInteger(input.playedCount) || input.playedCount < 0) {
    throw new Error("playedCount must be a non-negative integer");
  }
  if (input.remaining.length === 0) {
    throw new Error("winner has no remaining cards to score");
  }
  uniqueCards(input.remaining);

  const cong = input.playedCount === 0;
  const cardPenaltyMultiplier = cong ? 26 : input.remaining.length;
  const heoPenalties = scoreThoiHeo(input.remaining);
  const hangPenalties = scoreThoiHang(input.remaining);
  const heoMultiplier = sumMultipliers(heoPenalties);
  const hangMultiplier = sumMultipliers(hangPenalties);
  const totalMultiplier = cardPenaltyMultiplier + heoMultiplier + hangMultiplier;
  return {
    remainingCount: input.remaining.length,
    cong,
    cardPenaltyMultiplier,
    heoPenalties,
    hangPenalties,
    heoMultiplier,
    hangMultiplier,
    totalMultiplier,
    amount: totalMultiplier * input.tableStake
  };
}

/**
 * Instant-win loser payment: `26 × M` plus thối heo and thối hàng on all 13 cards.
 * Cóng is not added again. Spec 7.
 */
export function scoreInstantWinLoser(input: {
  readonly remaining: readonly Card[];
  readonly tableStake: number;
}): InstantWinLoserScore {
  assertTableStake(input.tableStake);
  uniqueCards(input.remaining);
  if (input.remaining.length !== HAND_SIZE) {
    throw new Error("tới trắng thối is scored on all 13 dealt cards");
  }
  const heoPenalties = scoreThoiHeo(input.remaining);
  const hangPenalties = scoreThoiHang(input.remaining);
  const heoMultiplier = sumMultipliers(heoPenalties);
  const hangMultiplier = sumMultipliers(hangPenalties);
  const totalMultiplier = 26 + heoMultiplier + hangMultiplier;
  return {
    heoPenalties,
    hangPenalties,
    heoMultiplier,
    hangMultiplier,
    totalMultiplier,
    amount: totalMultiplier * input.tableStake
  };
}
