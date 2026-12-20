import assert from "node:assert/strict";
import test from "node:test";
import {
  COMBO_KINDS,
  TIEN_LEN_RANKS,
  TIEN_LEN_SUITS,
  comboBeats,
  compareCombos,
  compareTienLenCards,
  identifyCombo,
  sortTienLenCards,
  tienLenCardByCode,
  tienLenCardsByCode,
  type ComboKind,
  type TienLenCombo
} from "../src/tien-len-combos.ts";

function cards(...codes: string[]) {
  return tienLenCardsByCode(codes);
}

function combo(...codes: string[]): TienLenCombo {
  const identified = identifyCombo(cards(...codes));
  assert.ok(identified, `expected a combo for ${codes.join(" ")}`);
  return identified;
}

function kindOf(...codes: string[]): ComboKind | null {
  return identifyCombo(cards(...codes))?.kind ?? null;
}

test("Tiến Lên rank order is 3 through A then 2", () => {
  assert.deepEqual(
    [...TIEN_LEN_RANKS],
    ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"]
  );
  const ordered = sortTienLenCards(
    cards("2s", "ah", "ks", "3h", "4c")
  ).map((card) => card.code);
  assert.deepEqual(ordered, ["3h", "4c", "ks", "ah", "2s"]);
});

test("suit order is Cơ > Rô > Chuồn > Bích", () => {
  assert.deepEqual([...TIEN_LEN_SUITS], ["spades", "clubs", "diamonds", "hearts"]);

  const hearts = tienLenCardByCode("7h");
  const diamonds = tienLenCardByCode("7d");
  const clubs = tienLenCardByCode("7c");
  const spades = tienLenCardByCode("7s");

  assert.ok(compareTienLenCards(hearts, diamonds) > 0);
  assert.ok(compareTienLenCards(diamonds, clubs) > 0);
  assert.ok(compareTienLenCards(clubs, spades) > 0);
  assert.ok(compareTienLenCards(hearts, spades) > 0);
  assert.equal(compareTienLenCards(hearts, hearts), 0);

  const weakest = tienLenCardByCode("3s");
  const strongest = tienLenCardByCode("2h");
  assert.ok(compareTienLenCards(strongest, weakest) > 0);
  assert.ok(compareTienLenCards(tienLenCardByCode("2s"), tienLenCardByCode("ah")) > 0);
});

test("identifies Rác as a single card", () => {
  assert.equal(kindOf("3s"), "single");
  assert.equal(kindOf("2h"), "single");
  assert.equal(combo("as").size, 1);
});

test("identifies Đôi as two cards of the same rank", () => {
  assert.equal(kindOf("5s", "5h"), "pair");
  assert.equal(kindOf("2c", "2d"), "pair");
  assert.equal(identifyCombo(cards("5s", "6s")), null);
});

test("identifies Sám as three cards of the same rank", () => {
  assert.equal(kindOf("9s", "9c", "9d"), "three");
  assert.equal(kindOf("2s", "2c", "2h"), "three");
  assert.equal(identifyCombo(cards("9s", "9c", "8d")), null);
});

test("identifies Sảnh of three or more consecutive cards without 2", () => {
  assert.equal(kindOf("3s", "4c", "5d"), "straight");
  assert.equal(kindOf("10s", "jh", "qc", "kd", "as"), "straight");
  assert.equal(kindOf("3s", "4s", "5s"), "straight");
  assert.equal(combo("3c", "5d", "4h").kind, "straight");
  assert.equal(identifyCombo(cards("3s", "4c")), null);
  assert.equal(identifyCombo(cards("as", "2c", "3d")), null);
  assert.equal(identifyCombo(cards("qs", "kc", "ad", "2h")), null);
  assert.equal(identifyCombo(cards("3s", "5c", "6d")), null);
});

test("identifies Ba đôi thông as three consecutive pairs without 2", () => {
  assert.equal(kindOf("js", "jh", "qs", "qd", "ks", "kc"), "three_pairs");
  assert.equal(kindOf("3s", "3h", "4c", "4d", "5s", "5h"), "three_pairs");
  assert.equal(identifyCombo(cards("as", "ah", "2c", "2d", "3s", "3h")), null);
  assert.equal(identifyCombo(cards("3s", "3h", "4c", "4d", "6s", "6h")), null);
  assert.equal(identifyCombo(cards("3s", "3h", "5c", "5d")), null);
});

test("identifies Bốn đôi thông as four consecutive pairs without 2", () => {
  assert.equal(
    kindOf("6s", "6h", "7c", "7d", "8s", "8h", "9c", "9d"),
    "four_pairs"
  );
  assert.equal(
    kindOf("js", "jh", "qs", "qd", "ks", "kh", "as", "ah"),
    "four_pairs"
  );
  assert.equal(
    identifyCombo(cards("qs", "qh", "ks", "kh", "as", "ah", "2c", "2d")),
    null
  );
});

test("identifies Tứ quý as four cards of the same rank", () => {
  assert.equal(kindOf("8s", "8c", "8d", "8h"), "four");
  assert.equal(kindOf("2s", "2c", "2d", "2h"), "four");
  assert.equal(identifyCombo(cards("8s", "8c", "8d", "7h")), null);
});

test("rejects empty sets, duplicates, and five consecutive pairs", () => {
  assert.equal(identifyCombo([]), null);
  assert.equal(identifyCombo(cards("3s", "3s")), null);
  assert.equal(
    identifyCombo(cards("3s", "3h", "4c", "4d", "5s", "5h", "6c", "6d", "7s", "7h")),
    null
  );
  assert.deepEqual([...COMBO_KINDS], [
    "single",
    "pair",
    "three",
    "straight",
    "three_pairs",
    "four",
    "four_pairs"
  ]);
});

test("Rác comparison uses rank, then suit Cơ > Rô > Chuồn > Bích", () => {
  assert.ok(comboBeats(cards("4s"), cards("3h")));
  assert.ok(comboBeats(cards("3h"), cards("3d")));
  assert.ok(comboBeats(cards("3d"), cards("3c")));
  assert.ok(comboBeats(cards("3c"), cards("3s")));
  assert.equal(comboBeats(cards("3s"), cards("3h")), false);
  assert.equal(comboBeats(cards("ah"), cards("2s")), false);
});

test("Đôi comparison uses rank, then the higher suit in the pair", () => {
  assert.ok(comboBeats(cards("6s", "6c"), cards("5h", "5d")));
  assert.ok(comboBeats(cards("7s", "7h"), cards("7c", "7d")));
  assert.ok(comboBeats(cards("7d", "7c"), cards("7s", "7c")));
  assert.equal(comboBeats(cards("7s", "7c"), cards("7d", "7h")), false);
  const left = combo("9s", "9h");
  const right = combo("9c", "9d");
  assert.ok((compareCombos(left, right) ?? 0) > 0);
});

test("Sám and Tứ quý comparison uses rank only", () => {
  assert.ok(comboBeats(cards("ks", "kc", "kd"), cards("qs", "qc", "qh")));
  assert.equal(comboBeats(cards("qs", "qc", "qh"), cards("ks", "kc", "kd")), false);
  assert.ok(comboBeats(cards("2s", "2c", "2d"), cards("as", "ac", "ah")));
  assert.ok(comboBeats(cards("9s", "9c", "9d", "9h"), cards("8s", "8c", "8d", "8h")));
  assert.ok(comboBeats(cards("2s", "2c", "2d", "2h"), cards("as", "ac", "ad", "ah")));
});

test("Sảnh comparison requires the same length, then last card rank and suit", () => {
  assert.equal(compareCombos(combo("3s", "4c", "5d"), combo("4s", "5c", "6d", "7h")), null);
  assert.equal(comboBeats(cards("4s", "5c", "6d", "7h"), cards("3s", "4c", "5d")), false);

  assert.ok(comboBeats(cards("4s", "5c", "6d"), cards("3s", "4c", "5h")));
  assert.ok(comboBeats(cards("3s", "4c", "5h"), cards("3c", "4d", "5s")));
  assert.ok(comboBeats(cards("3c", "4d", "5d"), cards("3s", "4s", "5c")));
  assert.equal(comboBeats(cards("3s", "4s", "5s"), cards("3h", "4h", "5h")), false);

  assert.ok(comboBeats(cards("10s", "jc", "qd", "kh", "as"), cards("9s", "10c", "jd", "qh", "ks")));
});

test("Đôi thông comparison uses the last pair", () => {
  assert.ok(
    comboBeats(
      cards("4s", "4h", "5c", "5d", "6s", "6h"),
      cards("3s", "3h", "4c", "4d", "5s", "5c")
    )
  );
  assert.ok(
    comboBeats(
      cards("3s", "3h", "4c", "4d", "5s", "5h"),
      cards("3c", "3d", "4s", "4h", "5c", "5d")
    )
  );
  assert.ok(
    comboBeats(
      cards("7s", "7h", "8c", "8d", "9s", "9h", "10c", "10d"),
      cards("6s", "6h", "7c", "7d", "8s", "8h", "9c", "9d")
    )
  );
});

test("different combo types cannot follow each other", () => {
  assert.equal(compareCombos(combo("5s", "5h"), combo("5c")), null);
  assert.equal(comboBeats(cards("5s", "5h"), cards("4s")), false);
  assert.equal(comboBeats(cards("8s", "8c", "8d", "8h"), cards("2h")), false);
  assert.equal(comboBeats(cards("3s", "3h", "4c", "4d", "5s", "5h"), cards("2c")), false);
});
