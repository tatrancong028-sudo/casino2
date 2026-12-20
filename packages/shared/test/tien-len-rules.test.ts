import assert from "node:assert/strict";
import test from "node:test";
import { tienLenCardsByCode } from "../src/tien-len-combos.ts";
import {
  INSTANT_WIN_KINDS,
  checkInstantWinsAfterDeal,
  chopMultiplier,
  detectInstantWin,
  evaluatePlay,
  recordChop,
  scoreInstantWinLoser,
  scoreLoser,
  scoreThoiHang,
  scoreThoiHeo,
  settleChopChain
} from "../src/tien-len-rules.ts";

function cards(...codes: string[]) {
  return tienLenCardsByCode(codes);
}

function hangKinds(...codes: string[]) {
  return scoreThoiHang(cards(...codes)).map((hang) => hang.kind);
}

test("instant-win ranks are ordered strongest first", () => {
  assert.deepEqual([...INSTANT_WIN_KINDS], [
    "dragon_flush",
    "dragon",
    "six_pairs",
    "five_pairs",
    "four_twos",
    "same_color",
    "four_threes_kind",
    "four_threes"
  ]);
});

test("detects Sảnh rồng đồng hoa after the deal", () => {
  const win = detectInstantWin(
    cards("3h", "4h", "5h", "6h", "7h", "8h", "9h", "10h", "jh", "qh", "kh", "ah", "2s")
  );
  assert.equal(win?.kind, "dragon_flush");
  assert.equal(win?.rank, 1);
});

test("detects Sảnh rồng of mixed suits", () => {
  const win = detectInstantWin(
    cards("3s", "4c", "5d", "6h", "7s", "8c", "9d", "10h", "js", "qc", "kd", "as", "2h")
  );
  assert.equal(win?.kind, "dragon");
  assert.equal(win?.rank, 2);
});

test("detects Sáu đôi", () => {
  const win = detectInstantWin(
    cards("3s", "3h", "4s", "4h", "5s", "5h", "6s", "6h", "7s", "7h", "8s", "8h", "9c")
  );
  assert.equal(win?.kind, "six_pairs");
});

test("detects Năm đôi thông without heo", () => {
  const win = detectInstantWin(
    cards("3s", "3h", "4s", "4h", "5s", "5h", "6s", "6h", "7s", "7h", "9c", "10d", "js")
  );
  assert.equal(win?.kind, "five_pairs");
  assert.equal(
    detectInstantWin(
      cards("as", "ah", "2s", "2h", "3s", "3h", "4s", "4h", "5s", "5h", "9c", "10d", "js")
    ),
    null
  );
});

test("detects Tứ quý heo and Tứ quý 3 on every deal", () => {
  assert.equal(
    detectInstantWin(
      cards("2s", "2c", "2d", "2h", "3s", "4c", "5d", "6h", "7s", "8c", "9d", "10h", "js")
    )?.kind,
    "four_twos"
  );
  assert.equal(
    detectInstantWin(
      cards("3s", "3c", "3d", "3h", "4s", "5c", "6d", "7h", "8s", "9c", "10d", "ks", "ah")
    )?.kind,
    "four_threes"
  );
});

test("detects Đồng màu and Bốn sám cô", () => {
  assert.equal(
    detectInstantWin(
      cards("3h", "4h", "5h", "6h", "7h", "8h", "9h", "10h", "jh", "qh", "kh", "2h", "2d")
    )?.kind,
    "same_color"
  );
  assert.equal(
    detectInstantWin(
      cards("3s", "3c", "3d", "4s", "4c", "4d", "5s", "5c", "5d", "6s", "6c", "6d", "7s")
    )?.kind,
    "four_threes_kind"
  );
});

test("a normal 13-card deal is not tới trắng", () => {
  assert.equal(
    detectInstantWin(
      cards("3s", "4c", "5d", "6h", "7s", "8c", "9d", "10h", "js", "qc", "kd", "2h", "2s")
    ),
    null
  );
});

test("checks tới trắng immediately after the deal and ranks simultaneous wins", () => {
  const none = checkInstantWinsAfterDeal([
    {
      playerId: "a",
      cards: cards("3s", "4c", "5d", "6h", "7s", "8c", "9d", "10h", "js", "qc", "kd", "2h", "2s")
    },
    {
      playerId: "b",
      cards: cards("3h", "4d", "5c", "6s", "7h", "8d", "9c", "10s", "jh", "qd", "kc", "2c", "2d")
    }
  ]);
  assert.equal(none, null);

  const ranked = checkInstantWinsAfterDeal([
    {
      playerId: "a",
      cards: cards("3s", "3c", "3d", "3h", "4s", "5c", "6d", "7h", "8s", "9c", "10d", "ks", "ah")
    },
    {
      playerId: "b",
      cards: cards("3h", "4h", "5h", "6h", "7h", "8h", "9h", "10h", "jh", "qh", "kh", "2h", "2d")
    }
  ]);
  assert.equal(ranked?.winnerId, "b");
  assert.equal(ranked?.instantWin.kind, "same_color");

  const sameRank = checkInstantWinsAfterDeal([
    {
      playerId: "a",
      cards: cards("3s", "3c", "4s", "4c", "5s", "5c", "6s", "6c", "7s", "7c", "8s", "8c", "ah")
    },
    {
      playerId: "b",
      cards: cards("3h", "3d", "4h", "4d", "5h", "5d", "6h", "6d", "7h", "7d", "8h", "8d", "2h")
    }
  ]);
  assert.equal(sameRank?.winnerId, "b");
  assert.equal(sameRank?.instantWin.kind, "six_pairs");
  assert.equal(sameRank?.instantWin.highestCard.code, "2h");
});

test("chop table follows heo and hàng rules and reuses combo comparison", () => {
  assert.equal(evaluatePlay(cards("3s", "3h", "4c", "4d", "5s", "5h"), cards("2h"))?.kind, "chop");
  assert.equal(evaluatePlay(cards("8s", "8c", "8d", "8h"), cards("2s", "2c"))?.kind, "chop");
  assert.equal(evaluatePlay(cards("3s", "3h", "4c", "4d", "5s", "5h"), cards("2s", "2c")), null);
  assert.equal(evaluatePlay(cards("2h"), cards("2d"))?.kind, "follow");
  assert.equal(
    evaluatePlay(
      cards("6s", "6h", "7c", "7d", "8s", "8h", "9c", "9d"),
      cards("2c", "2d")
    )?.kind,
    "chop"
  );
  assert.equal(
    evaluatePlay(
      cards("8s", "8c", "8d", "8h"),
      cards("3s", "3h", "4c", "4d", "5s", "5h")
    )?.kind,
    "chop"
  );
  assert.equal(evaluatePlay(cards("9s"), cards("3s", "3h", "4c", "4d", "5s", "5h")), null);
  assert.equal(evaluatePlay(cards("4h"), cards("4d"))?.kind, "follow");
  assert.ok((chopMultiplier(cards("2h"), cards("3s", "3h", "4c", "4d", "5s", "5h")) ?? 0) === 6);
});

test("chop chain pays the last chopper the summed coefficients", () => {
  const threePairs = cards("3s", "3h", "4c", "4d", "5s", "5h");
  const four = cards("8s", "8c", "8d", "8h");

  let chain = recordChop(null, {
    starterPlayerId: "a",
    chopperPlayerId: "b",
    choppedCards: cards("2h"),
    chopCards: threePairs
  });
  chain = recordChop(chain, {
    starterPlayerId: "b",
    chopperPlayerId: "c",
    choppedCards: threePairs,
    chopCards: four
  });

  const settled = settleChopChain(chain, 10);
  assert.equal(chain.lastChopperId, "c");
  assert.equal(settled.payerId, "a");
  assert.equal(settled.payeeId, "c");
  assert.equal(settled.multiplier, 12);
  assert.equal(settled.amount, 120);
});

test("three-layer chặt chồng still pays only the last chopper", () => {
  const threeLow = cards("3s", "3h", "4c", "4d", "5s", "5h");
  const threeHigh = cards("6s", "6h", "7c", "7d", "8s", "8h");
  const fourPairs = cards("9s", "9h", "10c", "10d", "js", "jh", "qs", "qh");

  let chain = recordChop(null, {
    starterPlayerId: "a",
    chopperPlayerId: "b",
    choppedCards: cards("2s"),
    chopCards: threeLow
  });
  chain = recordChop(chain, {
    starterPlayerId: "b",
    chopperPlayerId: "c",
    choppedCards: threeLow,
    chopCards: threeHigh
  });
  chain = recordChop(chain, {
    starterPlayerId: "c",
    chopperPlayerId: "d",
    choppedCards: threeHigh,
    chopCards: fourPairs
  });

  const settled = settleChopChain(chain, 50);
  assert.equal(settled.payerId, "a");
  assert.equal(settled.payeeId, "d");
  assert.equal(settled.multiplier, 3 + 3 + 9);
  assert.equal(settled.amount, 15 * 50);
});

test("thối heo uses Cơ/Rô 6×M and Chuồn/Bích 3×M", () => {
  const penalties = scoreThoiHeo(cards("2s", "2c", "2d", "2h", "3s"));
  assert.deepEqual(
    penalties.map((item) => [item.card.code, item.multiplier]),
    [
      ["2s", 3],
      ["2c", 3],
      ["2d", 6],
      ["2h", 6]
    ]
  );
});

test("thối hàng keeps tứ quý intact and skips straights", () => {
  assert.deepEqual(hangKinds("7s", "7c", "7d", "7h", "8s", "8c"), ["four", "pair"]);
  assert.equal(
    scoreThoiHang(cards("7s", "7c", "7d", "7h", "8s", "8c")).reduce(
      (sum, hang) => sum + hang.multiplier,
      0
    ),
    5
  );
  assert.deepEqual(hangKinds("3s", "4c", "5d", "6h"), []);
  assert.deepEqual(hangKinds("9s", "9c", "9d"), ["three"]);
  assert.deepEqual(
    hangKinds("3s", "3h", "4c", "4d", "5s", "5h", "6c", "6d"),
    ["four_pairs"]
  );
  assert.deepEqual(
    hangKinds("js", "jh", "qs", "qd", "ks", "kh"),
    ["three_pairs"]
  );
});

test("cóng is 26×M plus thối on 13 cards; a played card is not cóng", () => {
  const congHand = cards(
    "3s",
    "4c",
    "5d",
    "6h",
    "7s",
    "8c",
    "9d",
    "10h",
    "js",
    "qc",
    "kd",
    "2h",
    "as"
  );
  const cong = scoreLoser({ remaining: congHand, playedCount: 0, tableStake: 10 });
  assert.equal(cong.cong, true);
  assert.equal(cong.cardPenaltyMultiplier, 26);
  assert.equal(cong.heoMultiplier, 6);
  assert.equal(cong.hangMultiplier, 0);
  assert.equal(cong.amount, (26 + 6) * 10);

  const played = scoreLoser({
    remaining: cards("3s", "4c", "5d", "2s", "2c"),
    playedCount: 1,
    tableStake: 10
  });
  assert.equal(played.cong, false);
  assert.equal(played.cardPenaltyMultiplier, 5);
  assert.equal(played.heoMultiplier, 6);
  assert.equal(played.hangMultiplier, 1);
  assert.equal(played.amount, (5 + 6 + 1) * 10);
});

test("tới trắng losers pay 26×M plus thối, without a second cóng", () => {
  const remaining = cards(
    "7s",
    "7c",
    "7d",
    "7h",
    "8s",
    "8c",
    "2s",
    "3d",
    "4h",
    "5c",
    "6d",
    "9h",
    "10s"
  );
  const score = scoreInstantWinLoser({ remaining, tableStake: 10 });
  assert.equal(score.heoMultiplier, 3);
  assert.equal(score.hangMultiplier, 5);
  assert.equal(score.totalMultiplier, 26 + 3 + 5);
  assert.equal(score.amount, 340);
});
