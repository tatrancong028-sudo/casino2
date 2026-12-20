import {
  BACCARAT_CUT_REMAINING,
  BACCARAT_SHOE_DECKS,
  Shoe,
  type Card,
  type Rank,
  type RandomInt,
  type ShoeOptions
} from "./deck.js";

/**
 * Burn value `B` from BC-T01: `A = 1`, `2..9` = face, `10/J/Q/K = 10`.
 */
export function baccaratBurnValue(rank: Rank): number {
  if (rank === "A") {
    return 1;
  }
  if (rank === "10" || rank === "J" || rank === "Q" || rank === "K") {
    return 10;
  }
  return Number(rank);
}

export type BaccaratShoeOptions = {
  randomInt?: RandomInt;
  deckCount?: number;
  cutRemaining?: number;
};

export type BurnResult = {
  readonly indicator: Card;
  readonly burnValue: number;
  readonly cards: readonly Card[];
};

/**
 * Baccarat shoe manager (BC-T03).
 * Builds 8 × 52 = 416 cards, shuffles with the shared CSPRNG Fisher-Yates shoe,
 * burns the indicator plus `B` extra cards, then treats remaining ≤ 14 as the cut.
 * A hand already dealing may take cards from the last 14. The next hand opens a
 * new shoe automatically (shuffle + burn).
 */
export class BaccaratShoeManager {
  readonly deckCount: number;
  readonly cutRemaining: number;
  readonly total: number;
  readonly #shoe: Shoe;
  #burn: BurnResult;
  #handOpen = false;
  #shoeSerial = 1;

  constructor(options: BaccaratShoeOptions = {}) {
    const shoeOptions: ShoeOptions = {
      deckCount: options.deckCount ?? BACCARAT_SHOE_DECKS,
      cutRemaining: options.cutRemaining ?? BACCARAT_CUT_REMAINING,
      randomInt: options.randomInt
    };
    this.deckCount = shoeOptions.deckCount ?? BACCARAT_SHOE_DECKS;
    this.cutRemaining = shoeOptions.cutRemaining ?? BACCARAT_CUT_REMAINING;
    this.#shoe = new Shoe(shoeOptions);
    this.total = this.#shoe.total;
    this.#burn = this.#applyBurn();
  }

  get remaining(): number {
    return this.#shoe.remaining;
  }

  get dealtCount(): number {
    return this.#shoe.dealtCount;
  }

  get burnedCount(): number {
    return this.#burn.cards.length;
  }

  get burnValue(): number {
    return this.#burn.burnValue;
  }

  get burnIndicator(): Card {
    return this.#burn.indicator;
  }

  get burnedCards(): readonly Card[] {
    return this.#burn.cards;
  }

  get shoeSerial(): number {
    return this.#shoeSerial;
  }

  get handOpen(): boolean {
    return this.#handOpen;
  }

  remainingCards(): readonly Card[] {
    return this.#shoe.remainingCards();
  }

  hasReachedCut(): boolean {
    return this.#shoe.hasReachedCut();
  }

  canOpenHand(): boolean {
    return !this.#handOpen && this.remaining > this.cutRemaining;
  }

  /**
   * Open a hand. If the cut was reached after the previous hand, replace the
   * shoe first (shuffle + burn), then allow dealing.
   */
  beginHand(): void {
    if (this.#handOpen) {
      throw new Error("Baccarat hand already open");
    }
    if (this.#needsNewShoe()) {
      this.replaceShoe();
    }
    this.#handOpen = true;
  }

  /**
   * Finish the current hand. If remaining cards are at or under the cut,
   * automatically open a new shoe.
   */
  endHand(): boolean {
    if (!this.#handOpen) {
      throw new Error("no Baccarat hand is open");
    }
    this.#handOpen = false;
    if (this.#needsNewShoe()) {
      this.replaceShoe();
      return true;
    }
    return false;
  }

  /** Shuffle a new 416-card shoe with CSPRNG and burn. */
  replaceShoe(): void {
    if (this.#handOpen) {
      throw new Error("cannot replace shoe while a hand is dealing");
    }
    this.#shoe.reshuffle();
    this.#burn = this.#applyBurn();
    this.#shoeSerial += 1;
  }

  deal(count = 1): Card[] {
    this.#ensureHandForDeal();
    return this.#shoe.deal(count);
  }

  dealOne(): Card {
    this.#ensureHandForDeal();
    return this.#shoe.dealOne();
  }

  #needsNewShoe(): boolean {
    return this.#shoe.needsReshuffle();
  }

  #ensureHandForDeal(): void {
    if (this.#handOpen) {
      return;
    }
    this.beginHand();
  }

  #applyBurn(): BurnResult {
    const indicator = this.#shoe.dealOne();
    const burnValue = baccaratBurnValue(indicator.rank);
    const extra = this.#shoe.deal(burnValue);
    return {
      indicator,
      burnValue,
      cards: [indicator, ...extra]
    };
  }
}
