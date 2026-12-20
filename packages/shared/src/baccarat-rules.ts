import type { Card, Rank } from "./deck.js";
import { BaccaratShoeManager } from "./baccarat-shoe.js";

/** Two-card total of 8 or 9 is a Natural. */
export const BACCARAT_NATURAL_MIN = 8;

export type BaccaratScore = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type BaccaratOutcome = "player" | "banker" | "tie";

export type BaccaratHandResult = {
  readonly playerCards: readonly Card[];
  readonly bankerCards: readonly Card[];
  readonly playerTwoCardScore: number;
  readonly bankerTwoCardScore: number;
  readonly playerScore: number;
  readonly bankerScore: number;
  readonly natural: boolean;
  readonly playerDrewThird: boolean;
  readonly bankerDrewThird: boolean;
  readonly playerThirdCardValue: number | null;
  readonly outcome: BaccaratOutcome;
};

/**
 * Banker third-card matrix from BC-T01 mục 4.5.
 * Row = Banker two-card total `K` (0-7). Column = Player third-card value `T` (0-9).
 * `R` = draw, `D` = stand. Banker 8 or 9 is Natural and never uses this table.
 */
export const BANKER_THIRD_CARD_MATRIX = [
  "RRRRRRRRRR",
  "RRRRRRRRRR",
  "RRRRRRRRRR",
  "RRRRRRRRDR",
  "DDRRRRRRDD",
  "DDDDRRRRDD",
  "DDDDDDRRDD",
  "DDDDDDDDDD"
] as const;

/**
 * Playing value for Baccarat: `A = 1`, `2..9` = face, `10/J/Q/K = 0`.
 * This is not the burn value, where face cards count as 10.
 */
export function baccaratCardValue(rank: Rank): number {
  if (rank === "A") {
    return 1;
  }
  if (rank === "10" || rank === "J" || rank === "Q" || rank === "K") {
    return 0;
  }
  return Number(rank);
}

/** Hand total is the sum of card values modulo 10, always 0-9. */
export function baccaratHandScore(cards: readonly Pick<Card, "rank">[]): number {
  if (cards.length < 2 || cards.length > 3) {
    throw new Error("Baccarat hand must have 2 or 3 cards");
  }
  let sum = 0;
  for (const card of cards) {
    sum += baccaratCardValue(card.rank);
  }
  return sum % 10;
}

export function isBaccaratNatural(twoCardScore: number): boolean {
  assertBaccaratScore(twoCardScore, "two-card score");
  return twoCardScore >= BACCARAT_NATURAL_MIN;
}

/**
 * Player draws a third card when neither side has a Natural and the
 * Player two-card total is 0-5. Player stands on 6 or 7.
 */
export function playerDrawsThirdCard(
  playerTwoCardScore: number,
  bankerTwoCardScore: number
): boolean {
  assertBaccaratScore(playerTwoCardScore, "Player two-card score");
  assertBaccaratScore(bankerTwoCardScore, "Banker two-card score");
  if (isBaccaratNatural(playerTwoCardScore) || isBaccaratNatural(bankerTwoCardScore)) {
    return false;
  }
  return playerTwoCardScore <= 5;
}

/**
 * Banker third-card decision.
 * Pass `playerThirdCardValue` as `null` when Player stood.
 * When Player drew, pass the third-card playing value `T` in 0-9.
 */
export function bankerDrawsThirdCard(
  bankerTwoCardScore: number,
  playerTwoCardScore: number,
  playerThirdCardValue: number | null
): boolean {
  assertBaccaratScore(bankerTwoCardScore, "Banker two-card score");
  assertBaccaratScore(playerTwoCardScore, "Player two-card score");
  if (isBaccaratNatural(playerTwoCardScore) || isBaccaratNatural(bankerTwoCardScore)) {
    if (playerThirdCardValue !== null) {
      throw new Error("Natural hands do not take a Player third card");
    }
    return false;
  }

  const playerDrew = playerDrawsThirdCard(playerTwoCardScore, bankerTwoCardScore);
  if (playerDrew) {
    if (playerThirdCardValue === null) {
      throw new Error("Player third-card value is required when Player drew");
    }
    assertBaccaratScore(playerThirdCardValue, "Player third-card value");
    const row = BANKER_THIRD_CARD_MATRIX[bankerTwoCardScore];
    if (!row) {
      throw new Error("Banker third-card matrix has no row for this total");
    }
    return row[playerThirdCardValue] === "R";
  }

  if (playerThirdCardValue !== null) {
    throw new Error("Player third-card value must be absent when Player stood");
  }
  return bankerTwoCardScore <= 5;
}

export function baccaratOutcome(playerScore: number, bankerScore: number): BaccaratOutcome {
  assertBaccaratScore(playerScore, "Player score");
  assertBaccaratScore(bankerScore, "Banker score");
  if (playerScore > bankerScore) {
    return "player";
  }
  if (bankerScore > playerScore) {
    return "banker";
  }
  return "tie";
}

/**
 * Deal one Punto Banco hand from `draw`.
 * Order: Player, Banker, Player, Banker, then Player third if needed, then Banker third.
 */
export function resolveBaccaratHand(draw: () => Card): BaccaratHandResult {
  const playerCards: Card[] = [];
  const bankerCards: Card[] = [];
  playerCards.push(draw());
  bankerCards.push(draw());
  playerCards.push(draw());
  bankerCards.push(draw());

  const playerTwoCardScore = baccaratHandScore(playerCards);
  const bankerTwoCardScore = baccaratHandScore(bankerCards);
  const natural =
    isBaccaratNatural(playerTwoCardScore) || isBaccaratNatural(bankerTwoCardScore);

  let playerDrewThird = false;
  let bankerDrewThird = false;
  let playerThirdCardValue: number | null = null;

  if (playerDrawsThirdCard(playerTwoCardScore, bankerTwoCardScore)) {
    const third = draw();
    playerCards.push(third);
    playerDrewThird = true;
    playerThirdCardValue = baccaratCardValue(third.rank);
  }

  if (bankerDrawsThirdCard(bankerTwoCardScore, playerTwoCardScore, playerThirdCardValue)) {
    bankerCards.push(draw());
    bankerDrewThird = true;
  }

  const playerScore = baccaratHandScore(playerCards);
  const bankerScore = baccaratHandScore(bankerCards);

  return {
    playerCards,
    bankerCards,
    playerTwoCardScore,
    bankerTwoCardScore,
    playerScore,
    bankerScore,
    natural,
    playerDrewThird,
    bankerDrewThird,
    playerThirdCardValue,
    outcome: baccaratOutcome(playerScore, bankerScore)
  };
}

/**
 * Open a hand on the BC-T03 shoe, deal with the international third-card rules,
 * then close the hand so Cut Card replacement still runs.
 */
export function playBaccaratHand(shoe: BaccaratShoeManager): BaccaratHandResult {
  shoe.beginHand();
  try {
    return resolveBaccaratHand(() => shoe.dealOne());
  } finally {
    shoe.endHand();
  }
}

function assertBaccaratScore(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 9) {
    throw new Error(`${label} must be an integer from 0 to 9`);
  }
}
