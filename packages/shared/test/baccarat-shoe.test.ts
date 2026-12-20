import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BACCARAT_CUT_REMAINING,
  BACCARAT_SHOE_DECKS,
  BaccaratShoeManager,
  DECK_52_SIZE,
  RANKS_52,
  Shoe,
  baccaratBurnValue,
  createShoeCards,
  fisherYatesShuffle,
  type Card,
  type RandomInt
} from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const shoeSource = readFileSync(join(here, "../src/baccarat-shoe.ts"), "utf8");
const deckSource = readFileSync(join(here, "../src/deck.ts"), "utf8");

function codes(cards: readonly Card[]): string[] {
  return cards.map((card) => card.code);
}

function identityRng(): RandomInt {
  return (_min, maxExclusive) => maxExclusive - 1;
}

function orderedBurnedShoe(): { indicator: Card; extra: Card[]; remaining: Card[] } {
  const shuffled = fisherYatesShuffle(createShoeCards(BACCARAT_SHOE_DECKS), identityRng());
  const indicator = shuffled[0] as Card;
  const burnValue = baccaratBurnValue(indicator.rank);
  return {
    indicator,
    extra: shuffled.slice(1, 1 + burnValue),
    remaining: shuffled.slice(1 + burnValue)
  };
}

test("burn values follow Baccarat: A=1, 2-9 face, 10/J/Q/K=10", () => {
  assert.equal(baccaratBurnValue("A"), 1);
  assert.equal(baccaratBurnValue("2"), 2);
  assert.equal(baccaratBurnValue("9"), 9);
  assert.equal(baccaratBurnValue("10"), 10);
  assert.equal(baccaratBurnValue("J"), 10);
  assert.equal(baccaratBurnValue("Q"), 10);
  assert.equal(baccaratBurnValue("K"), 10);
  for (const rank of RANKS_52) {
    const value = baccaratBurnValue(rank);
    assert.equal(value >= 1 && value <= 10, true);
  }
});

test("Baccarat shoe manager holds 8 decks and 416 cards", () => {
  const manager = new BaccaratShoeManager({ randomInt: identityRng() });
  assert.equal(manager.deckCount, BACCARAT_SHOE_DECKS);
  assert.equal(manager.cutRemaining, BACCARAT_CUT_REMAINING);
  assert.equal(manager.total, 416);
  assert.equal(createShoeCards(8).length, 416);
  assert.equal(DECK_52_SIZE * 8, 416);

  const accounted = manager.burnedCount + manager.remaining;
  assert.equal(accounted, 416);

  const counts = new Map<string, number>();
  for (const card of [...manager.burnedCards, ...manager.remainingCards()]) {
    counts.set(card.code, (counts.get(card.code) ?? 0) + 1);
  }
  assert.equal(counts.size, 52);
  for (const count of counts.values()) {
    assert.equal(count, 8);
  }
});

test("shoe shuffle uses CSPRNG Fisher-Yates and never Math.random", () => {
  assert.equal(/Math\.random\s*\(/.test(shoeSource), false);
  assert.equal(/Math\.random\s*\(/.test(deckSource), false);
  assert.match(deckSource, /csprngInt/);
  assert.match(shoeSource, /new Shoe/);

  const original = Math.random;
  Math.random = () => {
    throw new Error("Math.random must not be used for Baccarat shuffle");
  };
  try {
    const first = new BaccaratShoeManager();
    const firstOrder = [
      ...codes(first.burnedCards),
      ...codes(first.remainingCards())
    ];
    const second = new BaccaratShoeManager();
    const secondOrder = [
      ...codes(second.burnedCards),
      ...codes(second.remainingCards())
    ];
    assert.equal(first.total, 416);
    assert.equal(firstOrder.length, 416);
    assert.notDeepEqual(firstOrder, secondOrder);
  } finally {
    Math.random = original;
  }
});

test("injected RNG produces a deterministic shuffle then burn", () => {
  const expected = orderedBurnedShoe();
  const manager = new BaccaratShoeManager({ randomInt: identityRng() });
  assert.equal(manager.burnIndicator.code, expected.indicator.code);
  assert.equal(manager.burnValue, baccaratBurnValue(expected.indicator.rank));
  assert.deepEqual(codes(manager.burnedCards), [
    expected.indicator.code,
    ...codes(expected.extra)
  ]);
  assert.deepEqual(codes(manager.remainingCards()), codes(expected.remaining));
});

test("burn removes the indicator plus B extra cards from play", () => {
  const manager = new BaccaratShoeManager({ randomInt: identityRng() });
  assert.equal(manager.burnIndicator.rank, "A");
  assert.equal(manager.burnValue, 1);
  assert.equal(manager.burnedCount, 2);
  assert.equal(manager.remaining, 414);
  assert.equal(manager.dealtCount, 2);
  assert.equal(manager.canOpenHand(), true);
  assert.equal(manager.hasReachedCut(), false);

  const remaining = manager.remainingCards();
  for (const burned of manager.burnedCards) {
    assert.equal(remaining.includes(burned), false);
  }
  const playable = manager.deal(4);
  for (const card of playable) {
    assert.equal(manager.burnedCards.includes(card), false);
  }
});

test("burn count is 1 plus the indicator burn value", () => {
  const reversePick: RandomInt = () => 0;
  const shuffled = fisherYatesShuffle(createShoeCards(8), reversePick);
  const indicator = shuffled[0] as Card;
  const expectedBurn = 1 + baccaratBurnValue(indicator.rank);
  const manager = new BaccaratShoeManager({ randomInt: reversePick });
  assert.equal(manager.burnIndicator.code, indicator.code);
  assert.equal(manager.burnedCount, expectedBurn);
  assert.equal(manager.remaining, 416 - expectedBurn);
});

test("cut at 14 remaining finishes the open hand then replaces the shoe", () => {
  const manager = new BaccaratShoeManager({ randomInt: identityRng() });
  const afterBurn = manager.remaining;
  manager.beginHand();
  manager.deal(afterBurn - 15);
  manager.endHand();
  assert.equal(manager.remaining, 15);
  assert.equal(manager.hasReachedCut(), false);
  assert.equal(manager.canOpenHand(), true);
  assert.equal(manager.shoeSerial, 1);

  manager.beginHand();
  manager.deal(1);
  assert.equal(manager.remaining, 14);
  assert.equal(manager.hasReachedCut(), true);
  assert.equal(manager.handOpen, true);
  const lastHandCards = manager.deal(5);
  assert.equal(lastHandCards.length, 5);
  assert.equal(manager.remaining, 9);
  assert.equal(manager.shoeSerial, 1);

  const replaced = manager.endHand();
  assert.equal(replaced, true);
  assert.equal(manager.shoeSerial, 2);
  assert.equal(manager.handOpen, false);
  assert.equal(manager.burnedCount + manager.remaining, 416);
  assert.equal(manager.remaining > BACCARAT_CUT_REMAINING, true);
  assert.equal(manager.hasReachedCut(), false);
  assert.equal(manager.canOpenHand(), true);
});

test("drawing to the cut card automatically opens a new shoe for the next hand", () => {
  const manager = new BaccaratShoeManager({ randomInt: identityRng() });
  manager.deal(manager.remaining - 14);
  assert.equal(manager.remaining, 14);
  assert.equal(manager.hasReachedCut(), true);
  manager.endHand();
  assert.equal(manager.shoeSerial, 2);
  assert.equal(manager.remaining, 414);

  const first = manager.dealOne();
  assert.equal(typeof first.code, "string");
  assert.equal(manager.shoeSerial, 2);
  assert.equal(manager.remaining, 413);
});

test("beginHand replaces the shoe when remaining is already at the cut", () => {
  const manager = new BaccaratShoeManager({
    randomInt: identityRng(),
    deckCount: 1,
    cutRemaining: 5
  });
  assert.equal(manager.total, 52);
  manager.beginHand();
  manager.deal(manager.remaining - 5);
  assert.equal(manager.remaining, 5);
  manager.endHand();
  assert.equal(manager.shoeSerial, 2);
  assert.equal(manager.remaining > 5, true);
});

test("generic CORE-T29 shoe still starts at 416 without burn", () => {
  const shoe = new Shoe({ randomInt: identityRng() });
  assert.equal(shoe.remaining, 416);
  assert.equal(shoe.dealtCount, 0);
});
