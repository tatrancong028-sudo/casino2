import assert from "node:assert/strict";
import test from "node:test";
import { createDeck52, type Card } from "../src/deck.ts";
import {
  POKER_HAND_RANKS,
  comparePokerHands,
  compareSevenCardHands,
  evaluateSevenCardHand,
  type PokerHandRank
} from "../src/poker-eval.ts";

const DECK = createDeck52();
const BY_CODE = new Map(DECK.map((card) => [card.code, card]));

function cards(...codes: string[]): Card[] {
  assert.equal(codes.length, 7, "tests always pass 7 cards from the 52-card deck");
  return codes.map((code) => {
    const card = BY_CODE.get(code);
    if (!card) {
      throw new Error(`unknown 52-card code: ${code}`);
    }
    return card;
  });
}

function rankOf(...codes: string[]): PokerHandRank {
  return evaluateSevenCardHand(cards(...codes)).rank;
}

test("evaluator uses cards from the existing 52-card deck", () => {
  assert.equal(DECK.length, 52);
  const hand = evaluateSevenCardHand(cards("as", "ks", "qs", "js", "10s", "2h", "3d"));
  for (const card of hand.cards) {
    assert.equal(BY_CODE.get(card.code), card);
  }
});

test("ranks all 10 Texas Hold'em hands from Royal Flush down to High Card", () => {
  const samples: Array<[PokerHandRank, string[]]> = [
    ["royal-flush", ["as", "ks", "qs", "js", "10s", "2h", "3d"]],
    ["straight-flush", ["9h", "8h", "7h", "6h", "5h", "ad", "kc"]],
    ["four-of-a-kind", ["ah", "ad", "ac", "as", "kh", "2c", "3d"]],
    ["full-house", ["ah", "ad", "ac", "kh", "kd", "2c", "3s"]],
    ["flush", ["ah", "kh", "9h", "6h", "2h", "3c", "4d"]],
    ["straight", ["9s", "8h", "7d", "6c", "5s", "ad", "2c"]],
    ["three-of-a-kind", ["ah", "ad", "ac", "kh", "2c", "3d", "4s"]],
    ["two-pair", ["ah", "ad", "kh", "kd", "2c", "3s", "4h"]],
    ["one-pair", ["ah", "ad", "kh", "qc", "2s", "3d", "4c"]],
    ["high-card", ["ah", "kd", "9c", "6s", "2h", "3d", "4c"]]
  ];

  assert.deepEqual(
    samples.map(([rank]) => rank),
    [...POKER_HAND_RANKS].reverse()
  );

  for (const [expected, codes] of samples) {
    assert.equal(rankOf(...codes), expected, codes.join(" "));
  }

  const ordered = samples.map(([, codes]) => evaluateSevenCardHand(cards(...codes)));
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const stronger = ordered[i];
    const weaker = ordered[i + 1];
    assert.ok(stronger && weaker);
    assert.ok(comparePokerHands(stronger, weaker) > 0);
    assert.ok(stronger.rankValue > weaker.rankValue);
  }
});

test("kicker decides one pair, two pair, trips, quads, flush, and high card", () => {
  const acePairKing = evaluateSevenCardHand(cards("ah", "ad", "kh", "qc", "9s", "3d", "2c"));
  const acePairQueen = evaluateSevenCardHand(cards("as", "ac", "qd", "jh", "9c", "3s", "2d"));
  assert.equal(acePairKing.rank, "one-pair");
  assert.equal(acePairQueen.rank, "one-pair");
  assert.deepEqual(acePairKing.kickers, [14, 13, 12, 9]);
  assert.deepEqual(acePairQueen.kickers, [14, 12, 11, 9]);
  assert.ok(comparePokerHands(acePairKing, acePairQueen) > 0);

  const acesKingsQueen = evaluateSevenCardHand(cards("ah", "ad", "kh", "kd", "qc", "3s", "2h"));
  const acesKingsJack = evaluateSevenCardHand(cards("as", "ac", "ks", "kc", "jd", "3c", "2d"));
  assert.equal(acesKingsQueen.rank, "two-pair");
  assert.deepEqual(acesKingsQueen.kickers, [14, 13, 12]);
  assert.ok(comparePokerHands(acesKingsQueen, acesKingsJack) > 0);

  const tripsAceKing = evaluateSevenCardHand(cards("ah", "ad", "ac", "kh", "9c", "3s", "2d"));
  const tripsAceQueen = evaluateSevenCardHand(cards("as", "ah", "ad", "qd", "jc", "3c", "2h"));
  assert.equal(tripsAceKing.rank, "three-of-a-kind");
  assert.ok(comparePokerHands(tripsAceKing, tripsAceQueen) > 0);

  const quadsAceKing = evaluateSevenCardHand(cards("ah", "ad", "ac", "as", "kh", "3c", "2d"));
  const quadsAceQueen = evaluateSevenCardHand(cards("ah", "ad", "ac", "as", "qd", "3s", "2c"));
  assert.equal(quadsAceKing.rank, "four-of-a-kind");
  assert.deepEqual(quadsAceKing.kickers, [14, 13]);
  assert.ok(comparePokerHands(quadsAceKing, quadsAceQueen) > 0);

  const flushAce = evaluateSevenCardHand(cards("ah", "kh", "9h", "6h", "3h", "2c", "4d"));
  const flushKing = evaluateSevenCardHand(cards("kh", "qh", "9h", "6h", "3h", "2c", "4d"));
  assert.equal(flushAce.rank, "flush");
  assert.deepEqual(flushAce.kickers, [14, 13, 9, 6, 3]);
  assert.ok(comparePokerHands(flushAce, flushKing) > 0);

  const highAce = evaluateSevenCardHand(cards("ah", "kd", "9c", "6s", "4h", "3d", "2c"));
  const highKing = evaluateSevenCardHand(cards("kh", "qd", "9c", "6s", "4h", "3d", "2c"));
  assert.equal(highAce.rank, "high-card");
  assert.deepEqual(highAce.kickers, [14, 13, 9, 6, 4]);
  assert.ok(comparePokerHands(highAce, highKing) > 0);
});

test("full house compares trips first, then the pair", () => {
  const acesOverKings = evaluateSevenCardHand(cards("ah", "ad", "ac", "kh", "kd", "2c", "3s"));
  const acesOverQueens = evaluateSevenCardHand(cards("as", "ah", "ad", "qh", "qd", "2d", "3c"));
  const kingsOverAces = evaluateSevenCardHand(cards("kh", "kd", "kc", "ah", "ad", "2s", "3h"));
  assert.equal(acesOverKings.rank, "full-house");
  assert.deepEqual(acesOverKings.kickers, [14, 13]);
  assert.ok(comparePokerHands(acesOverKings, acesOverQueens) > 0);
  assert.ok(comparePokerHands(acesOverKings, kingsOverAces) > 0);
});

test("two trips make a full house using the lower trips as the pair", () => {
  const hand = evaluateSevenCardHand(cards("ah", "ad", "ac", "kh", "kd", "kc", "2s"));
  assert.equal(hand.rank, "full-house");
  assert.deepEqual(hand.kickers, [14, 13]);
});

test("three pairs keep the top two pairs and use the third pair as kicker", () => {
  const hand = evaluateSevenCardHand(cards("ah", "ad", "kh", "kd", "qh", "qd", "2c"));
  assert.equal(hand.rank, "two-pair");
  assert.deepEqual(hand.kickers, [14, 13, 12]);
});

test("flush with six suited cards keeps the five highest", () => {
  const hand = evaluateSevenCardHand(cards("ah", "kh", "qh", "9h", "6h", "2h", "3c"));
  assert.equal(hand.rank, "flush");
  assert.deepEqual(
    hand.cards.map((card) => card.code),
    ["ah", "kh", "qh", "9h", "6h"]
  );
  assert.deepEqual(hand.kickers, [14, 13, 12, 9, 6]);
});

test("wheel A-2-3-4-5 is a 5-high straight and loses to a 6-high straight", () => {
  const wheel = evaluateSevenCardHand(cards("ah", "2c", "3d", "4s", "5h", "9c", "kd"));
  const sixHigh = evaluateSevenCardHand(cards("2h", "3c", "4d", "5s", "6h", "9d", "kc"));
  const broadway = evaluateSevenCardHand(cards("ah", "kd", "qc", "js", "10h", "2d", "3c"));

  assert.equal(wheel.rank, "straight");
  assert.deepEqual(wheel.kickers, [5]);
  assert.deepEqual(
    wheel.cards.map((card) => card.rank),
    ["5", "4", "3", "2", "A"]
  );
  assert.equal(sixHigh.rank, "straight");
  assert.deepEqual(sixHigh.kickers, [6]);
  assert.equal(broadway.rank, "straight");
  assert.deepEqual(broadway.kickers, [14]);
  assert.ok(comparePokerHands(sixHigh, wheel) > 0);
  assert.ok(comparePokerHands(broadway, sixHigh) > 0);
});

test("wheel straight flush is 5-high and is not a royal flush", () => {
  const steelWheel = evaluateSevenCardHand(cards("ah", "2h", "3h", "4h", "5h", "kd", "qc"));
  const sixHighFlush = evaluateSevenCardHand(cards("2s", "3s", "4s", "5s", "6s", "ad", "kc"));
  assert.equal(steelWheel.rank, "straight-flush");
  assert.deepEqual(steelWheel.kickers, [5]);
  assert.equal(sixHighFlush.rank, "straight-flush");
  assert.ok(comparePokerHands(sixHighFlush, steelWheel) > 0);
});

test("Q-K-A-2-3 is not a straight", () => {
  const wrap = evaluateSevenCardHand(cards("qh", "kd", "ac", "2s", "3h", "9c", "7d"));
  assert.equal(wrap.rank, "high-card");
  assert.deepEqual(wrap.kickers, [14, 13, 12, 9, 7]);
});

test("equal rank and kickers split even when suits differ", () => {
  const left = cards("ah", "kd", "9c", "6s", "4h", "3d", "2c");
  const right = cards("as", "kh", "9d", "6c", "4s", "3h", "2d");
  assert.equal(compareSevenCardHands(left, right), 0);
  assert.equal(evaluateSevenCardHand(left).score, evaluateSevenCardHand(right).score);
});

test("best five of seven are chosen, unused hole cards do not play", () => {
  const boardHeavy = evaluateSevenCardHand(cards("2c", "3d", "ah", "kh", "qh", "jh", "10h"));
  assert.equal(boardHeavy.rank, "royal-flush");
  assert.deepEqual(
    boardHeavy.cards.map((card) => card.code),
    ["ah", "kh", "qh", "jh", "10h"]
  );
});

test("rejects hands that are not seven unique 52-card cards", () => {
  assert.throws(() => evaluateSevenCardHand(cards("as", "ks", "qs", "js", "10s", "2h", "3d").slice(0, 5)), /exactly 7/);
  const dup = cards("as", "ks", "qs", "js", "10s", "2h", "3d");
  dup[6] = dup[0] as Card;
  assert.throws(() => evaluateSevenCardHand(dup), /duplicate card/);
});

test("direct 7-card scan evaluates a large batch without enumerating combinations", () => {
  const hand = cards("as", "ks", "qs", "js", "9h", "2c", "3d");
  const started = performance.now();
  let lastRank: PokerHandRank | undefined;
  for (let i = 0; i < 50_000; i += 1) {
    lastRank = evaluateSevenCardHand(hand).rank;
  }
  const elapsed = performance.now() - started;
  assert.equal(lastRank, "high-card");
  assert.ok(elapsed < 1000, `50k evaluations took ${elapsed.toFixed(1)}ms`);
});
