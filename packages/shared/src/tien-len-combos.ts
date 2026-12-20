import { RANKS_52, SUITS, createDeck52, type Card, type Rank, type Suit } from "./deck.js";

/** Tiến Lên rank order, low to high. Spec: `3 < 4 < … < A < 2`. */
export const TIEN_LEN_RANKS = [
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
  "2"
] as const;

/**
 * Suit order, low to high.
 * Spec: `Cơ > Rô > Chuồn > Bích`.
 */
export const TIEN_LEN_SUITS = ["spades", "clubs", "diamonds", "hearts"] as const;

export const COMBO_KINDS = [
  "single",
  "pair",
  "three",
  "straight",
  "three_pairs",
  "four",
  "four_pairs"
] as const;

export type ComboKind = (typeof COMBO_KINDS)[number];

export type TienLenCombo = {
  readonly kind: ComboKind;
  /** Cards sorted low to high by Tiến Lên rank, then suit. */
  readonly cards: readonly Card[];
  readonly size: number;
};

const RANK_VALUE = new Map<Rank, number>(
  TIEN_LEN_RANKS.map((rank, index) => [rank, index])
);

const SUIT_VALUE = new Map<Suit, number>(
  TIEN_LEN_SUITS.map((suit, index) => [suit, index])
);

const DECK_BY_KEY = new Map<string, Card>(
  createDeck52().map((card) => [cardKey(card.rank, card.suit), card])
);

const HEO_RANK: Rank = "2";

function cardKey(rank: Rank, suit: Suit): string {
  return `${rank}:${suit}`;
}

function rankValue(rank: Rank): number {
  const value = RANK_VALUE.get(rank);
  if (value === undefined) {
    throw new Error(`unknown Tiến Lên rank: ${rank}`);
  }
  return value;
}

function suitValue(suit: Suit): number {
  const value = SUIT_VALUE.get(suit);
  if (value === undefined) {
    throw new Error(`unknown Tiến Lên suit: ${suit}`);
  }
  return value;
}

function isKnownCard(card: Card): boolean {
  return (
    (RANKS_52 as readonly string[]).includes(card.rank) &&
    (SUITS as readonly string[]).includes(card.suit) &&
    DECK_BY_KEY.has(cardKey(card.rank, card.suit))
  );
}

/** Canonical deck card for a rank and suit. */
export function tienLenCard(rank: Rank, suit: Suit): Card {
  const card = DECK_BY_KEY.get(cardKey(rank, suit));
  if (!card) {
    throw new Error(`unknown Tiến Lên card: ${rank}${suit}`);
  }
  return card;
}

/** Look up a card by asset code such as `3s`, `10h`, or `2h`. */
export function tienLenCardByCode(code: string): Card {
  const normalized = code.trim().toLowerCase();
  for (const card of DECK_BY_KEY.values()) {
    if (card.code === normalized) {
      return card;
    }
  }
  throw new Error(`unknown Tiến Lên card code: ${code}`);
}

export function tienLenCardsByCode(codes: readonly string[]): Card[] {
  return codes.map((code) => tienLenCardByCode(code));
}

/** Compare two cards: rank first, then suit `Cơ > Rô > Chuồn > Bích`. */
export function compareTienLenCards(a: Card, b: Card): number {
  const rankDiff = rankValue(a.rank) - rankValue(b.rank);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  return suitValue(a.suit) - suitValue(b.suit);
}

export function sortTienLenCards(cards: readonly Card[]): Card[] {
  return cards.slice().sort(compareTienLenCards);
}

function uniqueNormalizedCards(cards: readonly Card[]): Card[] | null {
  if (cards.length === 0) {
    return null;
  }
  const seen = new Set<string>();
  const normalized: Card[] = [];
  for (const card of cards) {
    if (!isKnownCard(card)) {
      return null;
    }
    const key = cardKey(card.rank, card.suit);
    if (seen.has(key)) {
      return null;
    }
    seen.add(key);
    const canonical = DECK_BY_KEY.get(key);
    if (!canonical) {
      return null;
    }
    normalized.push(canonical);
  }
  return normalized;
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

function ranksAreConsecutiveNoHeo(ranks: readonly Rank[]): boolean {
  if (ranks.length === 0 || ranks.some((rank) => rank === HEO_RANK)) {
    return false;
  }
  const values = ranks.map(rankValue).sort((a, b) => a - b);
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] !== (values[i - 1] as number) + 1) {
      return false;
    }
  }
  return true;
}

function highestCard(cards: readonly Card[]): Card {
  const sorted = sortTienLenCards(cards);
  const last = sorted[sorted.length - 1];
  if (!last) {
    throw new Error("combo has no cards");
  }
  return last;
}

function makeCombo(kind: ComboKind, cards: readonly Card[]): TienLenCombo {
  return {
    kind,
    cards: sortTienLenCards(cards),
    size: cards.length
  };
}

/**
 * Identify a Tiến Lên play combo.
 * Returns `null` when the cards are not a legal Rác, Đôi, Sám, Sảnh,
 * 3/4 Đôi thông, or Tứ quý.
 */
export function identifyCombo(cards: readonly Card[]): TienLenCombo | null {
  const unique = uniqueNormalizedCards(cards);
  if (!unique) {
    return null;
  }

  const groups = groupByRank(unique);
  const ranks = [...groups.keys()];
  const counts = [...groups.values()].map((group) => group.length);

  if (unique.length === 1) {
    return makeCombo("single", unique);
  }

  if (unique.length === 2 && ranks.length === 1 && counts[0] === 2) {
    return makeCombo("pair", unique);
  }

  if (unique.length === 3 && ranks.length === 1 && counts[0] === 3) {
    return makeCombo("three", unique);
  }

  if (unique.length === 4 && ranks.length === 1 && counts[0] === 4) {
    return makeCombo("four", unique);
  }

  if (
    unique.length >= 3 &&
    ranks.length === unique.length &&
    ranksAreConsecutiveNoHeo(ranks)
  ) {
    return makeCombo("straight", unique);
  }

  if (
    unique.length === 6 &&
    ranks.length === 3 &&
    counts.every((count) => count === 2) &&
    ranksAreConsecutiveNoHeo(ranks)
  ) {
    return makeCombo("three_pairs", unique);
  }

  if (
    unique.length === 8 &&
    ranks.length === 4 &&
    counts.every((count) => count === 2) &&
    ranksAreConsecutiveNoHeo(ranks)
  ) {
    return makeCombo("four_pairs", unique);
  }

  return null;
}

function compareSameRankGroups(a: readonly Card[], b: readonly Card[]): number {
  const rankDiff = rankValue(a[0]!.rank) - rankValue(b[0]!.rank);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  return compareTienLenCards(highestCard(a), highestCard(b));
}

function lastPair(combo: TienLenCombo): Card[] {
  const groups = groupByRank(combo.cards);
  const lastRank = sortTienLenCards(combo.cards).at(-1)?.rank;
  if (!lastRank) {
    throw new Error("consecutive pairs have no last pair");
  }
  return groups.get(lastRank) ?? [];
}

/**
 * Compare two identified combos of the same type and the same size.
 * Returns a negative number when `a` is weaker, 0 when equal, positive when `a` is stronger.
 * Returns `null` when the combos cannot be compared (different type or length).
 */
export function compareCombos(a: TienLenCombo, b: TienLenCombo): number | null {
  if (a.kind !== b.kind || a.size !== b.size) {
    return null;
  }

  switch (a.kind) {
    case "single":
      return compareTienLenCards(a.cards[0]!, b.cards[0]!);
    case "pair":
    case "three":
    case "four":
      return compareSameRankGroups(a.cards, b.cards);
    case "straight":
      return compareTienLenCards(highestCard(a.cards), highestCard(b.cards));
    case "three_pairs":
    case "four_pairs":
      return compareSameRankGroups(lastPair(a), lastPair(b));
  }
}

/** True when both sets are legal combos and the first beats the second under follow rules. */
export function comboBeats(
  challenger: readonly Card[],
  current: readonly Card[]
): boolean {
  const left = identifyCombo(challenger);
  const right = identifyCombo(current);
  if (!left || !right) {
    return false;
  }
  const result = compareCombos(left, right);
  return result !== null && result > 0;
}
