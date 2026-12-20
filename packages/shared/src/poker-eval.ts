import { RANKS_52, SUITS, type Card, type Rank52, type Suit } from "./deck.js";

/** Texas Hold'em hand ranks, low to high. Royal Flush is distinct from Straight Flush. */
export const POKER_HAND_RANKS = [
  "high-card",
  "one-pair",
  "two-pair",
  "three-of-a-kind",
  "straight",
  "flush",
  "full-house",
  "four-of-a-kind",
  "straight-flush",
  "royal-flush"
] as const;

export type PokerHandRank = (typeof POKER_HAND_RANKS)[number];

export const POKER_HAND_RANK_VALUE: Record<PokerHandRank, number> = {
  "high-card": 1,
  "one-pair": 2,
  "two-pair": 3,
  "three-of-a-kind": 4,
  straight: 5,
  flush: 6,
  "full-house": 7,
  "four-of-a-kind": 8,
  "straight-flush": 9,
  "royal-flush": 10
};

export type PokerHand = {
  readonly rank: PokerHandRank;
  /** 1 = High Card … 10 = Royal Flush. */
  readonly rankValue: number;
  /**
   * Packed comparison key. Higher score wins. Equal scores split.
   * Suits are ignored, matching Texas Hold'em.
   */
  readonly score: number;
  /** Best five cards. Wheel straights list the Ace last. */
  readonly cards: readonly Card[];
  /** Rank values used to break ties, high to low. Ace is 14, wheel Ace is not a kicker. */
  readonly kickers: readonly number[];
};

const RANK_VALUE: Record<Rank52, number> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14
};

const RANK_SET = new Set<string>(RANKS_52);
const SUIT_SET = new Set<string>(SUITS);

function rankValue(rank: string): number {
  const value = RANK_VALUE[rank as Rank52];
  if (!value) {
    throw new Error(`invalid poker rank: ${rank}`);
  }
  return value;
}

function assertSevenCards(cards: readonly Card[]): void {
  if (cards.length !== 7) {
    throw new Error(`7-card evaluator requires exactly 7 cards, got ${cards.length}`);
  }
  const seen = new Set<string>();
  for (const card of cards) {
    if (!RANK_SET.has(card.rank) || !SUIT_SET.has(card.suit)) {
      throw new Error(`card is not from the 52-card deck: ${card.code}`);
    }
    const key = `${card.rank}:${card.suit}`;
    if (seen.has(key)) {
      throw new Error(`duplicate card in 7-card hand: ${card.code}`);
    }
    seen.add(key);
  }
}

function packScore(rankValue: number, kickers: readonly number[]): number {
  let score = rankValue << 20;
  for (let i = 0; i < 5; i += 1) {
    score |= (kickers[i] ?? 0) << (16 - i * 4);
  }
  return score;
}

function finish(rank: PokerHandRank, kickers: readonly number[], cards: readonly Card[]): PokerHand {
  const rankValue = POKER_HAND_RANK_VALUE[rank];
  return {
    rank,
    rankValue,
    score: packScore(rankValue, kickers),
    cards,
    kickers
  };
}

function rankMask(counts: Int8Array): number {
  let mask = 0;
  for (let rank = 2; rank <= 14; rank += 1) {
    if ((counts[rank] ?? 0) > 0) {
      mask |= 1 << rank;
    }
  }
  if ((counts[14] ?? 0) > 0) {
    mask |= 1 << 1;
  }
  return mask;
}

/** Highest straight top card, or 0. Wheel A-2-3-4-5 returns 5. */
function highestStraight(mask: number): number {
  for (let high = 14; high >= 5; high -= 1) {
    const window = 0b11111 << (high - 4);
    if ((mask & window) === window) {
      return high;
    }
  }
  return 0;
}

function ranksWhere(counts: Int8Array, pred: (count: number, rank: number) => boolean): number[] {
  const ranks: number[] = [];
  for (let rank = 14; rank >= 2; rank -= 1) {
    if (pred(counts[rank] ?? 0, rank)) {
      ranks.push(rank);
    }
  }
  return ranks;
}

function takeRankCards(cardsByRank: Card[][], rank: number, count: number): Card[] {
  const pool = cardsByRank[rank] ?? [];
  if (pool.length < count) {
    throw new Error(`missing ${count} cards of rank ${rank}`);
  }
  return pool.slice(0, count);
}

function kickerCards(cardsByRank: Card[][], ranks: readonly number[]): Card[] {
  return ranks.map((rank) => takeRankCards(cardsByRank, rank, 1)[0] as Card);
}

function highestKickers(counts: Int8Array, excluded: readonly number[], count: number): number[] {
  const skip = new Set(excluded);
  const kickers: number[] = [];
  for (let rank = 14; rank >= 2 && kickers.length < count; rank -= 1) {
    if (skip.has(rank) || (counts[rank] ?? 0) === 0) {
      continue;
    }
    kickers.push(rank);
  }
  if (kickers.length < count) {
    throw new Error("not enough kicker cards");
  }
  return kickers;
}

function straightCards(cardsByRank: Card[][], high: number): Card[] {
  const ranks = high === 5 ? [5, 4, 3, 2, 14] : [high, high - 1, high - 2, high - 3, high - 4];
  return kickerCards(cardsByRank, ranks);
}

function sortFlushHigh(cards: readonly Card[]): Card[] {
  return cards.slice().sort((a, b) => rankValue(b.rank) - rankValue(a.rank));
}

/**
 * Evaluate the best 5-card Texas Hold'em hand from 7 cards of the 52-card deck.
 * Direct rank/suit scan: no C(7,5) enumeration.
 */
export function evaluateSevenCardHand(cards: readonly Card[]): PokerHand {
  assertSevenCards(cards);

  const counts = new Int8Array(15);
  const cardsByRank: Card[][] = Array.from({ length: 15 }, () => []);
  const suitCounts: Record<Suit, number> = {
    clubs: 0,
    diamonds: 0,
    hearts: 0,
    spades: 0
  };
  const cardsBySuit: Record<Suit, Card[]> = {
    clubs: [],
    diamonds: [],
    hearts: [],
    spades: []
  };

  for (const card of cards) {
    const value = rankValue(card.rank);
    counts[value] = (counts[value] ?? 0) + 1;
    (cardsByRank[value] as Card[]).push(card);
    suitCounts[card.suit] += 1;
    cardsBySuit[card.suit].push(card);
  }

  let flushSuit: Suit | null = null;
  for (const suit of SUITS) {
    if (suitCounts[suit] >= 5) {
      flushSuit = suit;
      break;
    }
  }

  if (flushSuit) {
    const flushCards = cardsBySuit[flushSuit];
    const flushCounts = new Int8Array(15);
    const flushByRank: Card[][] = Array.from({ length: 15 }, () => []);
    for (const card of flushCards) {
      const value = rankValue(card.rank);
      flushCounts[value] = (flushCounts[value] ?? 0) + 1;
      (flushByRank[value] as Card[]).push(card);
    }
    const sfHigh = highestStraight(rankMask(flushCounts));
    if (sfHigh === 14) {
      return finish("royal-flush", [14], straightCards(flushByRank, 14));
    }
    if (sfHigh > 0) {
      return finish("straight-flush", [sfHigh], straightCards(flushByRank, sfHigh));
    }
  }

  const quadRanks = ranksWhere(counts, (count) => count === 4);
  if (quadRanks.length > 0) {
    const quads = quadRanks[0] as number;
    const kicker = highestKickers(counts, [quads], 1);
    return finish("four-of-a-kind", [quads, kicker[0] as number], [
      ...takeRankCards(cardsByRank, quads, 4),
      ...kickerCards(cardsByRank, kicker)
    ]);
  }

  const tripRanks = ranksWhere(counts, (count) => count >= 3);
  if (tripRanks.length > 0) {
    const trips = tripRanks[0] as number;
    let pair = 0;
    if (tripRanks.length > 1) {
      pair = tripRanks[1] as number;
    } else {
      const pairRanks = ranksWhere(counts, (count, rank) => rank !== trips && count >= 2);
      pair = pairRanks[0] ?? 0;
    }
    if (pair > 0) {
      return finish("full-house", [trips, pair], [
        ...takeRankCards(cardsByRank, trips, 3),
        ...takeRankCards(cardsByRank, pair, 2)
      ]);
    }
  }

  if (flushSuit) {
    const five = sortFlushHigh(cardsBySuit[flushSuit]).slice(0, 5);
    return finish(
      "flush",
      five.map((card) => rankValue(card.rank)),
      five
    );
  }

  const straightHigh = highestStraight(rankMask(counts));
  if (straightHigh > 0) {
    return finish("straight", [straightHigh], straightCards(cardsByRank, straightHigh));
  }

  if (tripRanks.length > 0) {
    const trips = tripRanks[0] as number;
    const kickers = highestKickers(counts, [trips], 2);
    return finish("three-of-a-kind", [trips, ...kickers], [
      ...takeRankCards(cardsByRank, trips, 3),
      ...kickerCards(cardsByRank, kickers)
    ]);
  }

  const pairRanks = ranksWhere(counts, (count) => count >= 2);
  if (pairRanks.length >= 2) {
    const highPair = pairRanks[0] as number;
    const lowPair = pairRanks[1] as number;
    const kicker = highestKickers(counts, [highPair, lowPair], 1);
    return finish("two-pair", [highPair, lowPair, kicker[0] as number], [
      ...takeRankCards(cardsByRank, highPair, 2),
      ...takeRankCards(cardsByRank, lowPair, 2),
      ...kickerCards(cardsByRank, kicker)
    ]);
  }

  if (pairRanks.length === 1) {
    const pair = pairRanks[0] as number;
    const kickers = highestKickers(counts, [pair], 3);
    return finish("one-pair", [pair, ...kickers], [
      ...takeRankCards(cardsByRank, pair, 2),
      ...kickerCards(cardsByRank, kickers)
    ]);
  }

  const kickers = highestKickers(counts, [], 5);
  return finish("high-card", kickers, kickerCards(cardsByRank, kickers));
}

/** Positive if `a` wins, negative if `b` wins, 0 on a split. */
export function comparePokerHands(a: PokerHand, b: PokerHand): number {
  return a.score - b.score;
}

export function compareSevenCardHands(a: readonly Card[], b: readonly Card[]): number {
  return comparePokerHands(evaluateSevenCardHand(a), evaluateSevenCardHand(b));
}
