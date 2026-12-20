import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  AbstractSessionFsm,
  BAU_CUA_FACES,
  BauCuaError,
  BauCuaSessionFsm,
  SESSION_PHASES,
  SessionFsmError,
  commitRoundOutcome,
  countFaces,
  createBauCuaSessionFsm,
  createHouseWorkerSession,
  isLegalTransition,
  multiplierFromRoll,
  rollDice,
  rollFace,
  rollMultiplier,
  type BauCuaRng,
  type SessionPhase
} from "../src/index.js";

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function sequenceRng(values: number[]): BauCuaRng & { calls: Array<[number, number]> } {
  const calls: Array<[number, number]> = [];
  let index = 0;
  return {
    calls,
    int(minInclusive, maxExclusive) {
      calls.push([minInclusive, maxExclusive]);
      if (index >= values.length) {
        throw new Error("sequence RNG exhausted");
      }
      const value = values[index];
      index += 1;
      void minInclusive;
      void maxExclusive;
      return value;
    }
  };
}

describe("BCU-T03 Bầu Cua session FSM", () => {
  test("inherits the shared house AbstractSessionFsm lifecycle", () => {
    const fsm = createBauCuaSessionFsm({ tableId: tableId("bcu") });
    assert.equal(fsm instanceof BauCuaSessionFsm, true);
    assert.equal(fsm instanceof AbstractSessionFsm, true);
    assert.equal(fsm.game, "bau-cua");
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.canAcceptBets(), true);

    const seen: SessionPhase[] = [fsm.getPhase()];
    for (let step = 0; step < 4; step += 1) {
      seen.push(fsm.advance().phase);
    }
    assert.deepEqual(seen, ["BETTING", "LOCKING", "REVEALING", "PAYOUT", "BETTING"]);
    assert.equal(fsm.getRound(), 2);
    assert.equal(fsm.canAcceptBets(), true);
  });

  test("illegal transitions stay rejected on the Bầu Cua machine", () => {
    const fsm = createBauCuaSessionFsm({ tableId: tableId("bcu-illegal") });
    for (const from of SESSION_PHASES) {
      while (fsm.getPhase() !== from) fsm.advance();
      for (const to of SESSION_PHASES) {
        if (isLegalTransition(from, to)) continue;
        assert.throws(
          () => fsm.transition(to),
          (error: unknown) => error instanceof SessionFsmError && error.code === "ILLEGAL_SESSION_TRANSITION"
        );
        assert.equal(fsm.getPhase(), from);
      }
      fsm.advance();
    }
  });

  test("house worker opens Bầu Cua with the inherited session machine", () => {
    const fsm = createHouseWorkerSession("bau-cua", tableId("house-bcu"));
    assert.equal(fsm instanceof BauCuaSessionFsm, true);
    assert.equal(fsm instanceof AbstractSessionFsm, true);
    assert.equal(fsm.game, "bau-cua");
  });

  test("CSPRNG faces stay in 0..5 and cover every mascot over many rolls", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      const face = rollFace();
      assert.equal(Number.isInteger(face), true);
      assert.equal(face >= 0 && face <= 5, true);
      seen.add(face);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5]);

    for (let i = 0; i < 200; i += 1) {
      const dice = rollDice();
      assert.equal(dice.length, 3);
      for (const face of dice) {
        assert.equal(face >= 0 && face <= 5, true);
      }
    }
  });

  test("committed round stores three faces in 0..5 and keeps dice order", () => {
    const rng = sequenceRng([0, 5, 2, 10]);
    const outcome = commitRoundOutcome({ multiplierEnabled: true }, rng);
    assert.deepEqual(outcome.dice, [0, 5, 2]);
    assert.deepEqual(outcome.faces, ["BAU", "NAI", "TOM"]);
    assert.deepEqual(outcome.counts, { 0: 1, 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 });
    assert.equal(BAU_CUA_FACES[0], "BAU");
    assert.equal(BAU_CUA_FACES[5], "NAI");
  });

  test("duplicate faces count 2 and 3 for later payout tasks", () => {
    assert.deepEqual(countFaces([1, 1, 4]), { 0: 0, 1: 2, 2: 0, 3: 0, 4: 1, 5: 0 });
    assert.deepEqual(countFaces([3, 3, 3]), { 0: 0, 1: 0, 2: 0, 3: 3, 4: 0, 5: 0 });
  });

  test("multiplier stays 1 and is not rolled when config disables it", () => {
    const rng = sequenceRng([1, 2, 3]);
    const outcome = commitRoundOutcome({ multiplierEnabled: false }, rng);
    assert.equal(outcome.multiplierEnabled, false);
    assert.equal(outcome.multiplier, 1);
    assert.equal(outcome.multiplierRoll, null);
    assert.deepEqual(rng.calls, [
      [0, 6],
      [0, 6],
      [0, 6]
    ]);

    const disabled = rollMultiplier(false, sequenceRng([999]));
    assert.deepEqual(disabled, { multiplier: 1, roll: null });
  });

  test("enabled multiplier maps the BCU-T01 roll table", () => {
    const cases: Array<[number, 1 | 2 | 3 | 5]> = [
      [0, 1],
      [939, 1],
      [940, 2],
      [984, 2],
      [985, 3],
      [996, 3],
      [997, 5],
      [999, 5]
    ];
    for (const [roll, multiplier] of cases) {
      assert.equal(multiplierFromRoll(roll), multiplier);
    }

    const rng = sequenceRng([4, 4, 4, 997]);
    const outcome = commitRoundOutcome({ multiplierEnabled: true }, rng);
    assert.equal(outcome.multiplierEnabled, true);
    assert.equal(outcome.multiplierRoll, 997);
    assert.equal(outcome.multiplier, 5);
    assert.deepEqual(rng.calls.at(-1), [0, 1000]);
  });

  test("default config enables the bonus multiplier", () => {
    const fsm = createBauCuaSessionFsm({
      tableId: tableId("bcu-default"),
      rng: sequenceRng([0, 1, 2, 940])
    });
    fsm.lock();
    fsm.reveal();
    const outcome = fsm.getRevealedOutcome();
    assert.equal(fsm.config.multiplierEnabled, true);
    assert.equal(outcome.multiplier, 2);
    assert.equal(outcome.multiplierRoll, 940);
  });

  test("outcome stays hidden until REVEALING and refreshes next round", () => {
    const rng = sequenceRng([0, 1, 2, 0, 5, 5, 5, 999]);
    const fsm = createBauCuaSessionFsm({
      tableId: tableId("bcu-hide"),
      multiplierEnabled: true,
      rng
    });

    assert.equal(fsm.isOutcomeRevealed(), false);
    assert.throws(
      () => fsm.getRevealedOutcome(),
      (error: unknown) => error instanceof BauCuaError && error.code === "OUTCOME_HIDDEN"
    );

    fsm.lock();
    assert.equal(fsm.isOutcomeRevealed(), false);
    assert.throws(() => fsm.getRevealedOutcome(), BauCuaError);
    assert.equal(fsm.publicSnapshot().outcome, null);
    assert.equal(JSON.stringify(fsm).includes('"dice"'), false);
    assert.equal(JSON.stringify(fsm.publicSnapshot()).includes('"dice"'), false);

    fsm.reveal();
    const first = fsm.getRevealedOutcome();
    assert.deepEqual(first.dice, [0, 1, 2]);
    assert.equal(first.multiplier, 1);
    assert.equal(fsm.isOutcomeRevealed(), true);

    fsm.payout();
    assert.deepEqual(fsm.getRevealedOutcome().dice, [0, 1, 2]);

    fsm.nextRound();
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.getRound(), 2);
    assert.throws(() => fsm.getRevealedOutcome(), BauCuaError);

    fsm.lock();
    fsm.reveal();
    const second = fsm.getRevealedOutcome();
    assert.deepEqual(second.dice, [5, 5, 5]);
    assert.equal(second.multiplier, 5);
    assert.equal(second.counts[5], 3);
  });

  test("disabled multiplier on the FSM never asks the RNG for a bonus roll", () => {
    const rng = sequenceRng([2, 2, 2, 3, 3, 3]);
    const fsm = createBauCuaSessionFsm({
      tableId: tableId("bcu-off"),
      multiplierEnabled: false,
      rng
    });
    fsm.lock();
    fsm.reveal();
    assert.equal(fsm.getRevealedOutcome().multiplier, 1);
    assert.equal(fsm.getRevealedOutcome().multiplierRoll, null);
    fsm.payout();
    fsm.nextRound();
    fsm.lock();
    fsm.reveal();
    assert.equal(fsm.getRevealedOutcome().multiplier, 1);
    assert.equal(
      rng.calls.every(([min, max]) => min === 0 && max === 6),
      true
    );
  });

  test("production RNG source is CSPRNG and does not call Math.random", () => {
    const source = readFileSync(fileURLToPath(new URL("../src/bau-cua.ts", import.meta.url)), "utf8");
    assert.equal(source.includes("Math.random"), false);
    assert.equal(source.includes("randomInt"), true);
    assert.equal(source.includes("node:crypto"), true);
  });
});
