import {
  RANKS_36,
  SUITS,
  type Card,
  type Rank36,
  type Suit
} from "./deck.js";

/** Suit order locked by 3C-T01: Rô > Cơ > Chuồn > Bích. */
export const BA_CAY_SUIT_ORDER = ["diamonds", "hearts", "clubs", "spades"] as const;

export const BA_CAY_SUIT_LABELS = {
  diamonds: "Rô",
  hearts: "Cơ",
  clubs: "Chuồn",
  spades: "Bích"
} as const;

const RANK36_SET = new Set<string>(RANKS_36);
const SUIT_SET = new Set<string>(SUITS);

const SUIT_STRENGTH: Record<Suit, number> = {
  diamonds: 4,
  hearts: 3,
  clubs: 2,
  spades: 1
};

/** Comparison rank. Ace is high even though it scores 1 point. */
const RANK_STRENGTH: Record<Rank36, number> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  A: 10
};

export type BaCayCard = Card & { readonly rank: Rank36 };

export type BaCayHandScore = {
  readonly cards: readonly [BaCayCard, BaCayCard, BaCayCard];
  /** Strongest card first, using rank then suit. */
  readonly orderedCards: readonly [BaCayCard, BaCayCard, BaCayCard];
  readonly pointValues: readonly [number, number, number];
  readonly total: number;
  /** 1–10. A remainder of 0 is 10. Sáp does not change this number. */
  readonly points: number;
  readonly sap: boolean;
};

export class BaCayScoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaCayScoreError";
  }
}

export function isBaCayRank(rank: string): rank is Rank36 {
  return RANK36_SET.has(rank);
}

export function isBaCayCard(card: Card): card is BaCayCard {
  return isBaCayRank(card.rank) && SUIT_SET.has(card.suit);
}

/** Point value: A = 1, 2..9 = face. */
export function baCayPointValue(card: Card): number {
  const checked = assertBaCayCard(card);
  return checked.rank === "A" ? 1 : Number(checked.rank);
}

/**
 * Compare two Ba Cây cards.
 * Positive when `left` is stronger. Rank `A > 9 > … > 2`, then suit `Rô > Cơ > Chuồn > Bích`.
 */
export function compareBaCayCards(left: Card, right: Card): number {
  const a = assertBaCayCard(left);
  const b = assertBaCayCard(right);
  const rankDelta = RANK_STRENGTH[a.rank] - RANK_STRENGTH[b.rank];
  if (rankDelta !== 0) {
    return rankDelta;
  }
  return SUIT_STRENGTH[a.suit] - SUIT_STRENGTH[b.suit];
}

export function baCayCardKey(card: Card): string {
  const checked = assertBaCayCard(card);
  return `${checked.rank}:${checked.suit}`;
}

/**
 * Score a 3-card Ba Cây hand from the 36-card deck.
 * `points = (v1 + v2 + v3) % 10`, and remainder 0 becomes 10.
 */
export function scoreBaCayHand(cards: readonly Card[]): BaCayHandScore {
  if (cards.length !== 3) {
    throw new BaCayScoreError(`Ba Cây hand must have 3 cards, got ${cards.length}`);
  }

  const checked = cards.map(assertBaCayCard);
  const keys = checked.map(baCayCardKey);
  if (new Set(keys).size !== 3) {
    throw new BaCayScoreError("Ba Cây hand cannot repeat a card");
  }

  const pointValues = checked.map(baCayPointValue) as [number, number, number];
  const total = pointValues[0] + pointValues[1] + pointValues[2];
  const remainder = total % 10;
  const points = remainder === 0 ? 10 : remainder;
  const sap = checked[0].rank === checked[1].rank && checked[1].rank === checked[2].rank;
  const orderedCards = checked
    .slice()
    .sort((left, right) => compareBaCayCards(right, left)) as [
    BaCayCard,
    BaCayCard,
    BaCayCard
  ];

  return {
    cards: checked as [BaCayCard, BaCayCard, BaCayCard],
    orderedCards,
    pointValues,
    total,
    points,
    sap
  };
}

/**
 * Compare two hands. Positive when `left` wins, negative when `right` wins, 0 on a full tie.
 *
 * Order: Sáp beats non-Sáp; higher Sáp rank; higher points (10 highest);
 * then strongest card, then second, then third.
 */
export function compareBaCayHands(left: readonly Card[], right: readonly Card[]): number {
  const a = scoreBaCayHand(left);
  const b = scoreBaCayHand(right);

  if (a.sap !== b.sap) {
    return a.sap ? 1 : -1;
  }

  if (a.sap && b.sap) {
    return RANK_STRENGTH[a.cards[0].rank] - RANK_STRENGTH[b.cards[0].rank];
  }

  if (a.points !== b.points) {
    return a.points - b.points;
  }

  for (let i = 0; i < 3; i += 1) {
    const delta = compareBaCayCards(a.orderedCards[i] as BaCayCard, b.orderedCards[i] as BaCayCard);
    if (delta !== 0) {
      return delta;
    }
  }

  return 0;
}

export function baCayHandBeats(left: readonly Card[], right: readonly Card[]): boolean {
  return compareBaCayHands(left, right) > 0;
}

function assertBaCayCard(card: Card): BaCayCard {
  if (!card || typeof card !== "object") {
    throw new BaCayScoreError("Ba Cây card is required");
  }
  if (!SUIT_SET.has(card.suit)) {
    throw new BaCayScoreError(`unknown suit: ${String(card.suit)}`);
  }
  if (!isBaCayRank(card.rank)) {
    throw new BaCayScoreError(
      `Ba Cây uses A–9 only, got rank ${String(card.rank)}`
    );
  }
  return card as BaCayCard;
}
