import { csprngInt } from "./csprng.js";

export const SUITS = ["clubs", "diamonds", "hearts", "spades"] as const;
export type Suit = (typeof SUITS)[number];

export const SUIT_CODES = {
  clubs: "c",
  diamonds: "d",
  hearts: "h",
  spades: "s"
} as const;

/** Full French deck ranks. */
export const RANKS_52 = [
  "A",
  "2",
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
  "K"
] as const;
export type Rank52 = (typeof RANKS_52)[number];

/** Ba Cây ranks: A through 9. No 10, J, Q, or K. */
export const RANKS_36 = ["A", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
export type Rank36 = (typeof RANKS_36)[number];

export type Rank = Rank52;
export type DeckKind = 52 | 36;

export type Card = {
  readonly rank: Rank;
  readonly suit: Suit;
  /** Filename stem used by design assets, e.g. `as`, `10h`, `kd`. */
  readonly code: string;
};

/** Uniform integer in `[minInclusive, maxExclusive)`. Default is CSPRNG. */
export type RandomInt = (minInclusive: number, maxExclusive: number) => number;

export const DECK_52_SIZE = 52;
export const DECK_36_SIZE = 36;
export const BACCARAT_SHOE_DECKS = 8;
export const BACCARAT_CUT_REMAINING = 14;

function cardCode(rank: Rank, suit: Suit): string {
  return `${rank.toLowerCase()}${SUIT_CODES[suit]}`;
}

function makeCard(rank: Rank, suit: Suit): Card {
  return { rank, suit, code: cardCode(rank, suit) };
}

function buildDeck(ranks: readonly Rank[]): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of ranks) {
      cards.push(makeCard(rank, suit));
    }
  }
  return cards;
}

/** Ordered 52-card deck: 13 ranks × 4 suits. */
export function createDeck52(): Card[] {
  return buildDeck(RANKS_52);
}

/** Ordered 36-card deck for Ba Cây: A–9 × 4 suits. */
export function createDeck36(): Card[] {
  return buildDeck(RANKS_36);
}

/** Concatenate `deckCount` ordered 52-card decks. */
export function createShoeCards(deckCount: number): Card[] {
  if (!Number.isInteger(deckCount) || deckCount < 1) {
    throw new Error("shoe deckCount must be a positive integer");
  }
  const cards: Card[] = [];
  for (let i = 0; i < deckCount; i += 1) {
    cards.push(...createDeck52());
  }
  return cards;
}

/**
 * Fisher-Yates (Durstenfeld) shuffle.
 * Index `j` is drawn from the CSPRNG unless a test injects `randomInt`.
 * Does not use the non-cryptographic Math PRNG.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  randomInt: RandomInt = csprngInt
): T[] {
  const shuffled = items.slice();
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) {
      throw new Error("shuffle randomInt must return an integer in range");
    }
    const swap = shuffled[i] as T;
    shuffled[i] = shuffled[j] as T;
    shuffled[j] = swap;
  }
  return shuffled;
}

function assertDealCount(count: number): void {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error("deal count must be a positive integer");
  }
}

/** Single standard deck with shuffle and deal. */
export class Deck {
  readonly kind: DeckKind;
  readonly size: number;
  readonly #randomInt: RandomInt;
  #cards: Card[];
  #next = 0;

  private constructor(kind: DeckKind, cards: Card[], randomInt: RandomInt) {
    this.kind = kind;
    this.size = cards.length;
    this.#cards = cards;
    this.#randomInt = randomInt;
  }

  static standard52(randomInt: RandomInt = csprngInt): Deck {
    return new Deck(52, createDeck52(), randomInt);
  }

  static standard36(randomInt: RandomInt = csprngInt): Deck {
    return new Deck(36, createDeck36(), randomInt);
  }

  get remaining(): number {
    return this.#cards.length - this.#next;
  }

  get dealtCount(): number {
    return this.#next;
  }

  remainingCards(): readonly Card[] {
    return this.#cards.slice(this.#next);
  }

  /** Rebuild the full ordered deck, then Fisher-Yates shuffle with CSPRNG. */
  shuffle(): void {
    const source = this.kind === 52 ? createDeck52() : createDeck36();
    this.#cards = fisherYatesShuffle(source, this.#randomInt);
    this.#next = 0;
  }

  deal(count = 1): Card[] {
    assertDealCount(count);
    if (this.remaining < count) {
      throw new Error(`deck has ${this.remaining} cards left, cannot deal ${count}`);
    }
    const dealt = this.#cards.slice(this.#next, this.#next + count);
    this.#next += count;
    return dealt;
  }

  dealOne(): Card {
    const [card] = this.deal(1);
    if (!card) {
      throw new Error("deck is empty");
    }
    return card;
  }
}

export type ShoeOptions = {
  deckCount?: number;
  cutRemaining?: number;
  randomInt?: RandomInt;
};

/**
 * Multi-deck shoe for Baccarat.
 * Default: 8 × 52 = 416 cards. Cut when 14 or fewer cards remain.
 * A hand already in progress may still deal from the last 14 cards.
 * Call `reshuffleIfNeeded` before opening the next hand.
 */
export class Shoe {
  readonly deckCount: number;
  readonly cutRemaining: number;
  readonly total: number;
  readonly #randomInt: RandomInt;
  #cards: Card[] = [];
  #next = 0;

  constructor(options: ShoeOptions = {}) {
    const deckCount = options.deckCount ?? BACCARAT_SHOE_DECKS;
    const cutRemaining = options.cutRemaining ?? BACCARAT_CUT_REMAINING;
    if (!Number.isInteger(deckCount) || deckCount < 1) {
      throw new Error("shoe deckCount must be a positive integer");
    }
    if (!Number.isInteger(cutRemaining) || cutRemaining < 0) {
      throw new Error("shoe cutRemaining must be an integer >= 0");
    }
    this.deckCount = deckCount;
    this.cutRemaining = cutRemaining;
    this.total = deckCount * DECK_52_SIZE;
    this.#randomInt = options.randomInt ?? csprngInt;
    this.reshuffle();
  }

  get remaining(): number {
    return this.#cards.length - this.#next;
  }

  get dealtCount(): number {
    return this.#next;
  }

  remainingCards(): readonly Card[] {
    return this.#cards.slice(this.#next);
  }

  isExhausted(): boolean {
    return this.remaining === 0;
  }

  hasReachedCut(): boolean {
    return this.remaining <= this.cutRemaining;
  }

  needsReshuffle(): boolean {
    return this.isExhausted() || this.hasReachedCut();
  }

  /** New shoe: rebuild all decks and Fisher-Yates shuffle with CSPRNG. */
  reshuffle(): void {
    this.#cards = fisherYatesShuffle(createShoeCards(this.deckCount), this.#randomInt);
    this.#next = 0;
  }

  /** Reshuffle when the shoe is empty or at/under the cut. */
  reshuffleIfNeeded(): boolean {
    if (!this.needsReshuffle()) {
      return false;
    }
    this.reshuffle();
    return true;
  }

  deal(count = 1): Card[] {
    assertDealCount(count);
    if (this.remaining < count) {
      throw new Error(`shoe has ${this.remaining} cards left, cannot deal ${count}`);
    }
    const dealt = this.#cards.slice(this.#next, this.#next + count);
    this.#next += count;
    return dealt;
  }

  dealOne(): Card {
    const [card] = this.deal(1);
    if (!card) {
      throw new Error("shoe is empty");
    }
    return card;
  }
}
