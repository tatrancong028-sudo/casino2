import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BACCARAT_CUT_REMAINING,
  BACCARAT_SHOE_DECKS,
  DECK_36_SIZE,
  DECK_52_SIZE,
  Deck,
  RANKS_36,
  RANKS_52,
  Shoe,
  SUITS,
  createDeck36,
  createDeck52,
  createShoeCards,
  fisherYatesShuffle,
  type Card,
  type RandomInt
} from "../src/deck.ts";

const here = dirname(fileURLToPath(import.meta.url));
const deckSource = readFileSync(join(here, "../src/deck.ts"), "utf8");

function codes(cards: readonly Card[]): string[] {
  return cards.map((card) => card.code);
}

function sortedCodes(cards: readonly Card[]): string[] {
  return codes(cards).slice().sort();
}

function identityRng(): RandomInt {
  return (_min, maxExclusive) => maxExclusive - 1;
}

test("52-card deck has 13 ranks, 4 suits, and unique codes", () => {
  const cards = createDeck52();
  assert.equal(cards.length, DECK_52_SIZE);
  assert.equal(new Set(codes(cards)).size, 52);
  assert.deepEqual(
    [...new Set(cards.map((card) => card.rank))],
    [...RANKS_52]
  );
  assert.deepEqual([...new Set(cards.map((card) => card.suit))], [...SUITS]);
  assert.ok(cards.some((card) => card.code === "as"));
  assert.ok(cards.some((card) => card.code === "10h"));
  assert.ok(cards.some((card) => card.code === "kd"));
});

test("36-card deck is A through 9 only", () => {
  const cards = createDeck36();
  assert.equal(cards.length, DECK_36_SIZE);
  assert.equal(new Set(codes(cards)).size, 36);
  assert.deepEqual(
    [...new Set(cards.map((card) => card.rank))],
    [...RANKS_36]
  );
  for (const card of cards) {
    assert.equal(["10", "J", "Q", "K"].includes(card.rank), false);
  }
  const full = Deck.standard36();
  assert.equal(full.size, 36);
  assert.equal(full.kind, 36);
  assert.equal(full.remaining, 36);
});

test("standard 52 deck reports size 52 before any deal", () => {
  const deck = Deck.standard52();
  assert.equal(deck.size, 52);
  assert.equal(deck.kind, 52);
  assert.equal(deck.remaining, 52);
  assert.equal(deck.dealtCount, 0);
});

test("Fisher-Yates draws each swap index from the injected RNG and never Math.random", () => {
  assert.equal(/Math\.random\s*\(/.test(deckSource), false);
  assert.match(deckSource, /csprngInt/);
  assert.match(deckSource, /randomInt: RandomInt = csprngInt/);

  const calls: Array<[number, number]> = [];
  const rng: RandomInt = (minInclusive, maxExclusive) => {
    calls.push([minInclusive, maxExclusive]);
    return minInclusive;
  };
  fisherYatesShuffle([0, 1, 2, 3, 4], rng);
  assert.deepEqual(calls, [
    [0, 5],
    [0, 4],
    [0, 3],
    [0, 2]
  ]);
});

test("shuffle uses CSPRNG by default and does not call Math.random", () => {
  const original = Math.random;
  Math.random = () => {
    throw new Error("Math.random must not be used for shuffle");
  };
  try {
    const deck52 = Deck.standard52();
    const before = codes(deck52.remainingCards());
    deck52.shuffle();
    assert.equal(deck52.remaining, 52);
    assert.deepEqual(sortedCodes(deck52.remainingCards()), sortedCodes(createDeck52()));
    const afterFirst = codes(deck52.remainingCards());
    deck52.shuffle();
    const afterSecond = codes(deck52.remainingCards());
    assert.deepEqual(sortedCodes(deck52.remainingCards()), sortedCodes(createDeck52()));
    assert.equal(afterFirst.length, before.length);
    assert.notDeepEqual(afterFirst, afterSecond);

    const deck36 = Deck.standard36();
    deck36.shuffle();
    assert.equal(deck36.remaining, 36);
    assert.deepEqual(sortedCodes(deck36.remainingCards()), sortedCodes(createDeck36()));
  } finally {
    Math.random = original;
  }
});

test("injected RNG produces a deterministic Fisher-Yates order", () => {
  const first = fisherYatesShuffle(["a", "b", "c", "d"], identityRng());
  const second = fisherYatesShuffle(["a", "b", "c", "d"], identityRng());
  assert.deepEqual(first, second);
  assert.deepEqual(first, ["a", "b", "c", "d"]);

  const reversePick: RandomInt = () => 0;
  assert.deepEqual(fisherYatesShuffle(["a", "b", "c"], reversePick), ["b", "c", "a"]);
});

test("deal removes cards from the top and tracks remaining count", () => {
  const deck = Deck.standard52(identityRng());
  deck.shuffle();
  const first = deck.dealOne();
  const pair = deck.deal(2);
  assert.equal(deck.remaining, 49);
  assert.equal(deck.dealtCount, 3);
  assert.equal(deck.remainingCards().includes(first), false);
  assert.equal(deck.remainingCards().includes(pair[0] as Card), false);
  assert.equal(deck.remainingCards().includes(pair[1] as Card), false);

  const rest = deck.deal(49);
  assert.equal(rest.length, 49);
  assert.equal(deck.remaining, 0);
  assert.throws(() => deck.dealOne(), /cannot deal/);
});

test("36-card deck can deal every card", () => {
  const deck = Deck.standard36(identityRng());
  deck.shuffle();
  const dealt = deck.deal(36);
  assert.equal(dealt.length, 36);
  assert.equal(new Set(codes(dealt)).size, 36);
  assert.equal(deck.remaining, 0);
});

test("Baccarat shoe holds 8 decks, 416 cards, cut at 14 remaining", () => {
  const shoe = new Shoe({ randomInt: identityRng() });
  assert.equal(shoe.deckCount, BACCARAT_SHOE_DECKS);
  assert.equal(shoe.cutRemaining, BACCARAT_CUT_REMAINING);
  assert.equal(shoe.total, 416);
  assert.equal(shoe.remaining, 416);
  assert.equal(createShoeCards(8).length, 416);
  const counts = new Map<string, number>();
  for (const card of shoe.remainingCards()) {
    counts.set(card.code, (counts.get(card.code) ?? 0) + 1);
  }
  assert.equal(counts.size, 52);
  for (const count of counts.values()) {
    assert.equal(count, 8);
  }
});

test("shoe tracks remaining cards and reshuffles at the cut", () => {
  const shoe = new Shoe({ deckCount: 1, cutRemaining: 5, randomInt: identityRng() });
  assert.equal(shoe.remaining, 52);
  shoe.deal(47);
  assert.equal(shoe.remaining, 5);
  assert.equal(shoe.hasReachedCut(), true);
  assert.equal(shoe.needsReshuffle(), true);
  assert.equal(shoe.isExhausted(), false);

  const lastHand = shoe.deal(3);
  assert.equal(lastHand.length, 3);
  assert.equal(shoe.remaining, 2);

  assert.equal(shoe.reshuffleIfNeeded(), true);
  assert.equal(shoe.remaining, 52);
  assert.equal(shoe.dealtCount, 0);
  assert.equal(shoe.needsReshuffle(), false);
});

test("shoe reshuffles when exhausted", () => {
  const shoe = new Shoe({ deckCount: 1, cutRemaining: 0, randomInt: identityRng() });
  shoe.deal(52);
  assert.equal(shoe.remaining, 0);
  assert.equal(shoe.isExhausted(), true);
  assert.equal(shoe.needsReshuffle(), true);
  assert.throws(() => shoe.dealOne(), /cannot deal/);
  assert.equal(shoe.reshuffleIfNeeded(), true);
  assert.equal(shoe.remaining, 52);
  assert.equal(shoe.isExhausted(), false);
  const next = shoe.dealOne();
  assert.equal(typeof next.code, "string");
  assert.equal(shoe.remaining, 51);
});

test("Baccarat default shoe reaches cut at 14 cards without opening a new shoe early", () => {
  const shoe = new Shoe({ randomInt: identityRng() });
  shoe.deal(416 - 15);
  assert.equal(shoe.remaining, 15);
  assert.equal(shoe.hasReachedCut(), false);
  shoe.deal(1);
  assert.equal(shoe.remaining, 14);
  assert.equal(shoe.hasReachedCut(), true);
  assert.equal(shoe.reshuffleIfNeeded(), true);
  assert.equal(shoe.remaining, 416);
});
