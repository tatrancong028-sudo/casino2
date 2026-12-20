import assert from "node:assert/strict";
import test from "node:test";
import { createDeck52, type Card } from "../src/deck.ts";
import { evaluateSevenCardHand } from "../src/poker-eval.ts";
import {
  POKER_MAX_PLAYERS,
  POKER_MIN_PLAYERS,
  buildPokerPots,
  seatsLeftOfDealer,
  settlePokerPots,
  splitPotAmount,
  type PokerPotPlayer
} from "../src/poker-pots.ts";

const DECK = createDeck52();
const BY_CODE = new Map(DECK.map((card) => [card.code, card]));

function card(code: string): Card {
  const found = BY_CODE.get(code);
  if (!found) {
    throw new Error(`unknown 52-card code: ${code}`);
  }
  return found;
}

function cards(...codes: string[]): Card[] {
  return codes.map(card);
}

function player(
  id: string,
  seat: number,
  contributed: number,
  hole: readonly [string, string] | undefined,
  folded = false
): PokerPotPlayer {
  return {
    id,
    seat,
    contributed,
    folded,
    holeCards: hole ? [card(hole[0]), card(hole[1])] : undefined
  };
}

function chipTotal(settlement: ReturnType<typeof settlePokerPots>, players: readonly PokerPotPlayer[]): number {
  const paid = Object.values(settlement.payouts).reduce((sum, amount) => sum + amount, 0);
  const putIn = players.reduce((sum, item) => sum + item.contributed, 0);
  return putIn - paid;
}

test("buildPokerPots layers main and side pots for 100 / 250 / 400 all-ins", () => {
  const built = buildPokerPots([
    player("a", 0, 100, ["ah", "ad"]),
    player("b", 1, 250, ["kh", "kd"]),
    player("c", 2, 400, ["qh", "qd"])
  ]);

  assert.deepEqual(built.refunds, [{ playerId: "c", amount: 150 }]);
  assert.equal(built.pots.length, 2);
  assert.equal(built.pots[0]?.kind, "main");
  assert.equal(built.pots[0]?.amount, 300);
  assert.deepEqual(built.pots[0]?.eligible, ["a", "b", "c"]);
  assert.equal(built.pots[1]?.kind, "side");
  assert.equal(built.pots[1]?.amount, 300);
  assert.deepEqual(built.pots[1]?.eligible, ["b", "c"]);
  assert.equal(built.potTotal, 600);
});

test("unequal all-in stacks award the short stack the main pot and the bigger hand the side pot", () => {
  const players = [
    player("short", 1, 100, ["ah", "ad"]),
    player("mid", 2, 250, ["2c", "3d"]),
    player("deep", 3, 400, ["kh", "kd"])
  ];
  const board = cards("ac", "7s", "9h", "jd", "4c");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(evaluateSevenCardHand([...cards("ah", "ad"), ...board]).rank, "three-of-a-kind");
  assert.equal(evaluateSevenCardHand([...cards("kh", "kd"), ...board]).rank, "one-pair");
  assert.deepEqual(settlement.refunds, [{ playerId: "deep", amount: 150 }]);
  assert.equal(settlement.payouts.short, 300);
  assert.equal(settlement.payouts.mid, 0);
  assert.equal(settlement.payouts.deep, 450);
  assert.equal(chipTotal(settlement, players), 0);
  assert.deepEqual(settlement.awards[0]?.winners, ["short"]);
  assert.deepEqual(settlement.awards[1]?.winners, ["deep"]);
});

test("nine unequal all-in stacks build eight pots after the uncalled refund", () => {
  const players = Array.from({ length: 9 }, (_, index) =>
    player(`p${index + 1}`, index, (index + 1) * 10, undefined, false)
  );
  const built = buildPokerPots(players);

  assert.equal(players.length, POKER_MAX_PLAYERS);
  assert.deepEqual(built.refunds, [{ playerId: "p9", amount: 10 }]);
  assert.equal(built.pots.length, 8);
  assert.equal(built.pots[0]?.kind, "main");
  assert.equal(built.pots[0]?.amount, 90);
  assert.deepEqual(
    built.pots.map((pot) => pot.amount),
    [90, 80, 70, 60, 50, 40, 30, 20]
  );
  assert.equal(built.pots[7]?.eligible.length, 2);
  assert.equal(built.potTotal, 440);
});

test("nine-player showdown reuses the 7-card evaluator on every live hand", () => {
  const holeCodes: Array<readonly [string, string]> = [
    ["ah", "ad"],
    ["kh", "kd"],
    ["qh", "qd"],
    ["jh", "jd"],
    ["10h", "10d"],
    ["9h", "9d"],
    ["8h", "8d"],
    ["7h", "7d"],
    ["6h", "6d"]
  ];
  const players = holeCodes.map((hole, index) => player(`p${index + 1}`, index, (index + 1) * 10, hole));
  const board = cards("2c", "3d", "5s", "8c", "9s");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(Object.keys(settlement.hands).length, 9);
  let bestId = "p1";
  let bestScore = -1;
  for (const [index, hole] of holeCodes.entries()) {
    const expected = evaluateSevenCardHand([...cards(hole[0], hole[1]), ...board]);
    const id = `p${index + 1}`;
    assert.equal(settlement.hands[id]?.score, expected.score);
    if (expected.score > bestScore) {
      bestScore = expected.score;
      bestId = id;
    }
  }
  assert.deepEqual(settlement.awards[0]?.winners, [bestId]);
  assert.ok((settlement.payouts[bestId] ?? 0) >= 90);
  assert.equal(chipTotal(settlement, players), 0);
});

test("heads-up unequal stacks refund the uncalled excess", () => {
  const players = [
    player("btn", 0, 100, ["2c", "3d"]),
    player("bb", 1, 40, ["ah", "ad"])
  ];
  const board = cards("ac", "7s", "9h", "jd", "4c");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(players.length, POKER_MIN_PLAYERS);
  assert.deepEqual(settlement.refunds, [{ playerId: "btn", amount: 60 }]);
  assert.equal(settlement.pots[0]?.amount, 80);
  assert.equal(settlement.payouts.bb, 80);
  assert.equal(settlement.payouts.btn, 60);
  assert.equal(chipTotal(settlement, players), 0);
});

test("split pot divides a tied main pot and pays the odd chip left of the dealer", () => {
  const players = [
    player("left", 1, 50, ["2c", "3d"]),
    player("right", 2, 50, ["2h", "3s"]),
    player("btn", 0, 50, ["9c", "8d"])
  ];
  const board = cards("ah", "kh", "qh", "jh", "10h");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(settlement.pots[0]?.amount, 150);
  assert.deepEqual(settlement.awards[0]?.winners.slice().sort(), ["btn", "left", "right"]);
  assert.equal(settlement.payouts.left, 50);
  assert.equal(settlement.payouts.right, 50);
  assert.equal(settlement.payouts.btn, 50);
  assert.equal(chipTotal(settlement, players), 0);
});

test("odd leftover chips go to the winner closest to the dealer", () => {
  const players = [
    player("dealer", 0, 17, ["kh", "kd"]),
    player("near", 1, 17, ["ah", "ad"]),
    player("far", 3, 17, ["as", "ac"])
  ];
  const board = cards("2c", "7d", "9h", "js", "4s");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.deepEqual(settlement.refunds, []);
  assert.equal(settlement.pots[0]?.amount, 51);
  assert.deepEqual(settlement.awards[0]?.winners.slice().sort(), ["far", "near"]);
  assert.equal(settlement.payouts.near, 26);
  assert.equal(settlement.payouts.far, 25);
  assert.equal(settlement.payouts.dealer, 0);
  assert.equal(chipTotal(settlement, players), 0);

  const split = splitPotAmount(5, ["dealer", "near", "far"], players, 0);
  assert.equal(split.near, 2);
  assert.equal(split.far, 2);
  assert.equal(split.dealer, 1);
});

test("odd chips continue clockwise when more than one chip remains", () => {
  const players = [
    player("a", 1, 5, ["2c", "3d"]),
    player("b", 2, 5, ["2h", "3s"]),
    player("c", 4, 5, ["9c", "8d"])
  ];
  const payouts = splitPotAmount(8, ["c", "a", "b"], players, 0);
  assert.deepEqual(seatsLeftOfDealer([1, 2, 4, 0], 0), [1, 2, 4, 0]);
  assert.equal(payouts.a, 3);
  assert.equal(payouts.b, 3);
  assert.equal(payouts.c, 2);
});

test("folded chips stay in the pot and a folder cannot win", () => {
  const players = [
    player("folder", 1, 100, ["ah", "ad"], true),
    player("hero", 2, 100, ["2c", "3d"]),
    player("villain", 3, 100, ["kh", "kd"])
  ];
  const board = cards("ac", "7s", "9h", "jd", "4c");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(settlement.pots[0]?.amount, 300);
  assert.deepEqual(settlement.pots[0]?.eligible, ["hero", "villain"]);
  assert.equal(settlement.payouts.villain, 300);
  assert.equal(settlement.payouts.folder, 0);
  assert.equal(settlement.payouts.hero, 0);
  assert.equal(settlement.hands.folder, undefined);
});

test("a split main pot can pay separately from a unique side-pot winner", () => {
  const players = [
    player("short", 1, 40, ["ah", "kh"]),
    player("mid", 2, 100, ["2c", "3d"]),
    player("deep", 3, 100, ["ad", "kd"])
  ];
  const board = cards("as", "7c", "9h", "jd", "4s");
  const settlement = settlePokerPots({ players, board, dealerSeat: 0 });

  assert.equal(settlement.pots[0]?.amount, 120);
  assert.equal(settlement.pots[1]?.amount, 120);
  assert.deepEqual(settlement.awards[0]?.winners.slice().sort(), ["deep", "short"]);
  assert.deepEqual(settlement.awards[1]?.winners, ["deep"]);
  assert.equal(settlement.payouts.short, 60);
  assert.equal(settlement.payouts.mid, 0);
  assert.equal(settlement.payouts.deep, 180);
  assert.equal(chipTotal(settlement, players), 0);
});

test("the last live player wins without showing cards", () => {
  const players = [
    player("folder", 1, 30, undefined, true),
    player("winner", 2, 30, undefined),
    player("other", 3, 30, undefined, true)
  ];
  const settlement = settlePokerPots({ players, board: [], dealerSeat: 0 });
  assert.equal(settlement.payouts.winner, 90);
  assert.equal(settlement.payouts.folder, 0);
  assert.equal(settlement.payouts.other, 0);
  assert.deepEqual(settlement.hands, {});
});

test("rejects non-integer chips, tables outside 2-9, and duplicate cards", () => {
  assert.throws(
    () =>
      buildPokerPots([
        player("a", 0, 10.5, ["ah", "ad"]),
        player("b", 1, 10, ["kh", "kd"])
      ]),
    /integer xu/
  );
  assert.throws(() => buildPokerPots([player("solo", 0, 10, ["ah", "ad"])]), /2-9 players/);
  const ten = Array.from({ length: 10 }, (_, index) => player(`p${index}`, index, 10, ["ah", "ad"]));
  assert.throws(() => buildPokerPots(ten), /2-9 players/);
  assert.throws(
    () =>
      settlePokerPots({
        players: [
          player("a", 0, 20, ["ah", "ad"]),
          player("b", 1, 20, ["ah", "kd"])
        ],
        board: cards("2c", "3c", "4s", "5h", "9c"),
        dealerSeat: 0
      }),
    /duplicate card/
  );
});
