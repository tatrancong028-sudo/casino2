import assert from "node:assert/strict";
import test from "node:test";
import {
  BONUS_PRIZE_MULTIPLES,
  FREE_SPIN_CAP,
  FREE_SPIN_MULTIPLIER,
  bonusPrizeXu,
  countSymbol,
  evaluateFeatures,
  remainingAfterAward,
  scatterAwardFor
} from "../src/slot/features.ts";
import { evaluatePaylines, PAYLINES, ROW_COUNT, REEL_COUNT, type SlotMatrix, type SlotSymbol } from "../src/slot/math.ts";
import { SlotFeatureSession } from "../src/slot/session.ts";
import { MemorySlotFeatureStore } from "../src/slot/store.ts";

function blankMatrix(fill: SlotSymbol = "JACK"): SlotMatrix {
  return Array.from({ length: ROW_COUNT }, () => Array.from({ length: REEL_COUNT }, () => fill));
}

function placeScatters(matrix: SlotMatrix, count: number): void {
  for (let reel = 0; reel < count; reel += 1) {
    matrix[0]![reel] = "SCATTER";
  }
}

function placeBonus(matrix: SlotMatrix, count: number): void {
  for (let reel = 0; reel < count; reel += 1) {
    matrix[2]![reel] = "BONUS";
  }
}

function lineWinMatrix(): SlotMatrix {
  const matrix = blankMatrix("KING");
  const line = PAYLINES[0]!;
  for (let reel = 0; reel < REEL_COUNT; reel += 1) {
    matrix[line[reel]!]![reel] = reel < 3 ? "ACE" : "QUEEN";
  }
  matrix[0]![0] = "TEN";
  matrix[2]![0] = "JACK";
  return matrix;
}

test("three or more Scatters award Free Spins from the SL-T01 table", () => {
  assert.deepEqual(scatterAwardFor(3), { payMultiple: 2, freeSpins: 10 });
  assert.deepEqual(scatterAwardFor(4), { payMultiple: 10, freeSpins: 15 });
  assert.deepEqual(scatterAwardFor(5), { payMultiple: 50, freeSpins: 20 });
  assert.equal(scatterAwardFor(2), null);

  const three = blankMatrix("JACK");
  placeScatters(three, 3);
  const paid = evaluateFeatures(three, 50, false);
  assert.equal(countSymbol(three, "SCATTER"), 3);
  assert.equal(paid.scatterCount, 3);
  assert.equal(paid.freeSpinsAwarded, 10);
  assert.equal(paid.scatterWin, 2 * 50);
  assert.equal(paid.multiplier, 1);

  const four = blankMatrix("JACK");
  placeScatters(four, 4);
  assert.equal(evaluateFeatures(four, 50, false).freeSpinsAwarded, 15);
  assert.equal(evaluateFeatures(four, 50, false).scatterWin, 10 * 50);

  const five = blankMatrix("JACK");
  placeScatters(five, 5);
  assert.equal(evaluateFeatures(five, 50, false).freeSpinsAwarded, 20);
  assert.equal(evaluateFeatures(five, 50, false).scatterWin, 50 * 50);
});

test("Free Spin line and Scatter wins use multiplier 2", () => {
  const matrix = lineWinMatrix();
  const paidLines = evaluatePaylines(matrix, 50);
  assert.ok(paidLines.totalWin > 0);

  const paid = evaluateFeatures(matrix, 50, false);
  const free = evaluateFeatures(matrix, 50, true);
  assert.equal(paid.multiplier, 1);
  assert.equal(free.multiplier, FREE_SPIN_MULTIPLIER);
  assert.equal(paid.lineWin, paidLines.totalWin);
  assert.equal(free.lineWin, paid.lineWin * 2);
  assert.equal(free.lineWin, paidLines.totalWin * FREE_SPIN_MULTIPLIER);

  const scatterMatrix = blankMatrix("JACK");
  placeScatters(scatterMatrix, 3);
  const paidScatter = evaluateFeatures(scatterMatrix, 50, false);
  const freeScatter = evaluateFeatures(scatterMatrix, 50, true);
  assert.equal(paidScatter.scatterWin, 100);
  assert.equal(freeScatter.scatterWin, 200);
  assert.equal(freeScatter.freeSpinsAwarded, 10);
});

test("three Bonus symbols open the mini-game prize table", () => {
  const matrix = blankMatrix("JACK");
  placeBonus(matrix, 3);
  const result = evaluateFeatures(matrix, 50, false);
  assert.equal(result.bonusCount, 3);
  assert.equal(result.bonusTriggered, true);
  assert.deepEqual([...BONUS_PRIZE_MULTIPLES], [5, 8, 10, 12, 20]);
  assert.equal(bonusPrizeXu(0, 50, 1), 5 * 50);
  assert.equal(bonusPrizeXu(4, 50, 1), 20 * 50);
  assert.equal(bonusPrizeXu(2, 50, 2), 10 * 50 * 2);
});

test("awarding Free Spins stores remaining spins and multiplier 2", async () => {
  const store = new MemorySlotFeatureStore();
  const session = new SlotFeatureSession(store);
  const matrix = blankMatrix("JACK");
  placeScatters(matrix, 3);

  const play = await session.playPaidSpin({
    userId: "user-award",
    totalBet: 50,
    handId: "11111111-1111-1111-1111-111111111111",
    matrix
  });

  assert.equal(play.result.freeSpinsAwarded, 10);
  assert.ok(play.state);
  assert.equal(play.state.remainingFreeSpins, 10);
  assert.equal(play.state.playedFreeSpins, 0);
  assert.equal(play.state.multiplier, 2);
  assert.equal(play.state.totalBet, 50);
  assert.equal(play.state.handId, "11111111-1111-1111-1111-111111111111");
  assert.equal(play.state.freeSpinCap, FREE_SPIN_CAP);
});

test("returning player resumes the same remaining spins and multiplier", async () => {
  const store = new MemorySlotFeatureStore();
  const firstVisit = new SlotFeatureSession(store);
  const trigger = blankMatrix("JACK");
  placeScatters(trigger, 3);

  await firstVisit.playPaidSpin({
    userId: "user-resume",
    totalBet: 250,
    handId: "22222222-2222-2222-2222-222222222222",
    matrix: trigger
  });

  const quiet = lineWinMatrix();
  await firstVisit.playFreeSpin({ userId: "user-resume", matrix: quiet });
  await firstVisit.playFreeSpin({ userId: "user-resume", matrix: quiet });
  await firstVisit.playFreeSpin({ userId: "user-resume", matrix: quiet });

  const beforeLeave = await firstVisit.resume("user-resume");
  assert.ok(beforeLeave);
  assert.equal(beforeLeave.remainingFreeSpins, 7);
  assert.equal(beforeLeave.playedFreeSpins, 3);
  assert.equal(beforeLeave.multiplier, 2);
  assert.equal(beforeLeave.totalBet, 250);
  assert.ok(beforeLeave.unpaidWin > 0);

  const afterLeave = new SlotFeatureSession(store);
  const resumed = await afterLeave.resume("user-resume");
  assert.ok(resumed);
  assert.equal(resumed.remainingFreeSpins, beforeLeave.remainingFreeSpins);
  assert.equal(resumed.playedFreeSpins, beforeLeave.playedFreeSpins);
  assert.equal(resumed.multiplier, beforeLeave.multiplier);
  assert.equal(resumed.unpaidWin, beforeLeave.unpaidWin);
  assert.equal(resumed.handId, beforeLeave.handId);
  assert.equal(resumed.totalBet, beforeLeave.totalBet);

  await assert.rejects(
    () => afterLeave.playPaidSpin({ userId: "user-resume", totalBet: 250, matrix: quiet }),
    /free spins still open/
  );

  const continued = await afterLeave.playFreeSpin({ userId: "user-resume", matrix: quiet });
  assert.equal(continued.result.multiplier, 2);
  assert.equal(continued.result.lineWin, evaluateFeatures(quiet, 250, true).lineWin);
  assert.ok(continued.state);
  assert.equal(continued.state.remainingFreeSpins, 6);
  assert.equal(continued.state.playedFreeSpins, 4);
  assert.equal(continued.state.multiplier, 2);
});

test("leaving during Bonus restores the same pending mini-game", async () => {
  const store = new MemorySlotFeatureStore();
  const session = new SlotFeatureSession(store);
  const matrix = blankMatrix("JACK");
  placeBonus(matrix, 3);

  const play = await session.playPaidSpin({
    userId: "user-bonus",
    totalBet: 50,
    handId: "33333333-3333-3333-3333-333333333333",
    matrix
  });
  assert.ok(play.state?.pendingBonus);
  assert.equal(play.state.pendingBonus.resolved, false);
  assert.equal(play.state.remainingFreeSpins, 0);
  assert.equal(play.state.multiplier, 1);

  const resumed = await new SlotFeatureSession(store).resume("user-bonus");
  assert.ok(resumed?.pendingBonus);
  assert.deepEqual(resumed.pendingBonus.prizeMultiples, [5, 8, 10, 12, 20]);
  assert.equal(resumed.pendingBonus.multiplier, 1);
  assert.equal(resumed.handId, "33333333-3333-3333-3333-333333333333");

  const resolved = await session.resolveBonus({ userId: "user-bonus", pickIndex: 3 });
  assert.equal(resolved.prizeXu, 12 * 50);
  assert.equal(resolved.multiplier, 1);
  assert.equal(await session.resume("user-bonus"), null);
});

test("Bonus during a Free Spin uses multiplier 2", async () => {
  const store = new MemorySlotFeatureStore();
  const session = new SlotFeatureSession(store);
  const trigger = blankMatrix("JACK");
  placeScatters(trigger, 3);
  await session.playPaidSpin({
    userId: "user-fs-bonus",
    totalBet: 50,
    handId: "44444444-4444-4444-4444-444444444444",
    matrix: trigger
  });

  const bonusSpin = blankMatrix("JACK");
  placeBonus(bonusSpin, 3);
  const free = await session.playFreeSpin({ userId: "user-fs-bonus", matrix: bonusSpin });
  assert.equal(free.result.multiplier, 2);
  assert.equal(free.result.bonusTriggered, true);
  assert.ok(free.state?.pendingBonus);
  assert.equal(free.state.pendingBonus.multiplier, 2);

  await assert.rejects(
    () => session.playFreeSpin({ userId: "user-fs-bonus", matrix: lineWinMatrix() }),
    /pending bonus/
  );

  const resolved = await session.resolveBonus({ userId: "user-fs-bonus", pickIndex: 1 });
  assert.equal(resolved.prizeXu, 8 * 50 * 2);
  assert.equal(resolved.multiplier, 2);
  assert.ok(resolved.state);
  assert.equal(resolved.state.remainingFreeSpins, 9);
  assert.equal(resolved.state.multiplier, 2);
});

test("retrigger adds Free Spins and the cap stops at 50 played spins", () => {
  assert.equal(remainingAfterAward(0, 9, 10, 50), 19);
  assert.equal(remainingAfterAward(46, 4, 10, 50), 4);
  assert.equal(remainingAfterAward(50, 0, 10, 50), 0);
});
