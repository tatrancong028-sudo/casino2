import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { hashServerSeed } from "@casino/shared";
import {
  AbstractSessionFsm,
  TAI_XIU_BALANCING_MS,
  TAI_XIU_BETTING_MS,
  TAI_XIU_PHASE_MS,
  TAI_XIU_REVEAL_MS,
  TAI_XIU_ROUND_MS,
  TaiXiuSessionFsm,
  classifyTaiXiu,
  createHouseWorkerSession,
  createTaiXiuSessionFsm,
  rollTaiXiuDice,
  taiXiuOutcomeHash,
  verifyTaiXiuFair,
  type TaiXiuDice,
  type TaiXiuEntropy
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function fixedEntropy(seed: string, faces: number[]): TaiXiuEntropy {
  let index = 0;
  return {
    serverSeed: () => seed,
    die: () => {
      const face = faces[index % faces.length];
      index += 1;
      return face;
    }
  };
}

describe("TX-T03 Tài Xỉu session FSM", () => {
  test("inherits the shared AbstractSessionFsm lifecycle", () => {
    const fsm = createTaiXiuSessionFsm({ tableId: tableId("tx") });
    assert.equal(fsm instanceof TaiXiuSessionFsm, true);
    assert.equal(fsm instanceof AbstractSessionFsm, true);
    assert.equal(fsm.game, "tai-xiu");
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.canAcceptBets(), true);
    assert.equal(fsm.lock().phase, "LOCKING");
    assert.equal(fsm.canAcceptBets(), false);
    assert.equal(fsm.reveal().phase, "REVEALING");
    assert.equal(fsm.payout().phase, "PAYOUT");
    assert.equal(fsm.nextRound().phase, "BETTING");
    assert.equal(fsm.getRound(), 2);
  });

  test("maps Betting 45s, Balance 5s, and Reveal 10s onto the shared phases", () => {
    assert.equal(TAI_XIU_BETTING_MS, 45_000);
    assert.equal(TAI_XIU_BALANCING_MS, 5_000);
    assert.equal(TAI_XIU_REVEAL_MS, 10_000);
    assert.equal(TAI_XIU_ROUND_MS, 60_000);
    assert.equal(TAI_XIU_PHASE_MS.BETTING, 45_000);
    assert.equal(TAI_XIU_PHASE_MS.LOCKING, 5_000);
    assert.equal(TAI_XIU_PHASE_MS.REVEALING, 10_000);
    assert.equal(
      TAI_XIU_PHASE_MS.BETTING + TAI_XIU_PHASE_MS.LOCKING + TAI_XIU_PHASE_MS.REVEALING,
      TAI_XIU_ROUND_MS
    );

    let now = 1_000_000;
    const fsm = createTaiXiuSessionFsm({
      tableId: tableId("clock"),
      now: () => now,
      entropy: fixedEntropy("seed-clock", [4, 5, 6])
    });

    assert.equal(fsm.taiXiuSnapshot().taiXiuPhase, "BETTING");
    assert.equal(fsm.remainingMs(), 45_000);
    now += 44_999;
    assert.deepEqual(fsm.tick(now), []);
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.canAcceptBets(), true);

    now += 1;
    const toBalance = fsm.tick(now);
    assert.equal(toBalance.length, 1);
    assert.equal(fsm.getPhase(), "LOCKING");
    assert.equal(fsm.taiXiuSnapshot().taiXiuPhase, "BALANCING");
    assert.equal(fsm.canAcceptBets(), false);
    assert.equal(fsm.remainingMs(), 5_000);

    now += 5_000;
    fsm.tick(now);
    assert.equal(fsm.getPhase(), "REVEALING");
    assert.equal(fsm.taiXiuSnapshot().taiXiuPhase, "REVEAL");
    assert.equal(fsm.remainingMs(), 10_000);

    now += 9_999;
    assert.deepEqual(fsm.tick(now), []);
    assert.equal(fsm.getPhase(), "REVEALING");

    now += 1;
    const finished = fsm.tick(now);
    assert.deepEqual(
      finished.map((event) => event.phase),
      ["PAYOUT", "BETTING"]
    );
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.getRound(), 2);
    assert.equal(fsm.canAcceptBets(), true);
    assert.equal(fsm.taiXiuSnapshot().taiXiuPhase, "BETTING");
  });

  test("a late tick catches up every elapsed window and keeps the scheduled boundary", () => {
    const started = 2_000_000;
    let now = started;
    const fsm = createTaiXiuSessionFsm({
      tableId: tableId("late"),
      now: () => now,
      entropy: fixedEntropy("seed-late", [1, 2, 3])
    });

    now = started + 45_250;
    const intoBalance = fsm.tick(now);
    assert.deepEqual(
      intoBalance.map((event) => event.phase),
      ["LOCKING"]
    );
    assert.equal(fsm.getPhase(), "LOCKING");
    assert.equal(fsm.remainingMs(now), 4_750);
    assert.equal(fsm.taiXiuSnapshot(now).dice, undefined);

    now = started + 50_000;
    const intoReveal = fsm.tick(now);
    assert.deepEqual(
      intoReveal.map((event) => event.phase),
      ["REVEALING"]
    );
    assert.equal(fsm.getPhase(), "REVEALING");
    assert.equal(fsm.remainingMs(now), 10_000);
    assert.deepEqual(fsm.taiXiuSnapshot(now).dice, [1, 2, 3]);

    now = started + 60_000;
    const nextRound = fsm.tick(now);
    assert.deepEqual(
      nextRound.map((event) => event.phase),
      ["PAYOUT", "BETTING"]
    );
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.getRound(), 2);
    assert.equal(fsm.remainingMs(now), 45_000);

    now = started + 60_000 + 45_250 + 5_000 + 10_000;
    const acrossRound = fsm.tick(now);
    assert.deepEqual(
      acrossRound.map((event) => event.phase),
      ["LOCKING", "REVEALING", "PAYOUT", "BETTING"]
    );
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.getRound(), 3);
    assert.equal(fsm.remainingMs(now), 44_750);
  });

  test("rejects a duration override whose windows do not total 60s", () => {
    assert.throws(
      () =>
        createTaiXiuSessionFsm({
          tableId: tableId("bad"),
          durations: { bettingMs: 40_000, balancingMs: 5_000, revealMs: 10_000 }
        }),
      /60/
    );
  });

  test("commits three CSPRNG dice and a provably fair hash before betting, and hides faces until reveal", () => {
    const entropy = fixedEntropy("server-seed-alpha", [1, 2, 3]);
    const fsm = createTaiXiuSessionFsm({
      tableId: tableId("fair"),
      entropy
    });
    const open = fsm.taiXiuSnapshot();
    assert.equal(open.fair.serverSeedHash, hashServerSeed("server-seed-alpha"));
    assert.equal(
      open.fair.serverSeedHash,
      createHash("sha256").update("server-seed-alpha", "utf8").digest("hex")
    );
    assert.equal(open.fair.outcomeHash, taiXiuOutcomeHash("server-seed-alpha", [1, 2, 3]));
    assert.equal(open.dice, undefined);
    assert.equal(open.serverSeed, undefined);
    assert.equal(open.result, undefined);

    fsm.lock();
    const balanced = fsm.taiXiuSnapshot();
    assert.equal(balanced.fair.outcomeHash, open.fair.outcomeHash);
    assert.equal(balanced.dice, undefined);

    fsm.reveal();
    const revealed = fsm.taiXiuSnapshot();
    assert.deepEqual(revealed.dice, [1, 2, 3]);
    assert.equal(revealed.sum, 6);
    assert.equal(revealed.result, "XIU");
    assert.equal(revealed.bao, false);
    assert.equal(revealed.serverSeed, "server-seed-alpha");
    assert.equal(
      verifyTaiXiuFair({
        serverSeed: revealed.serverSeed!,
        serverSeedHash: revealed.fair.serverSeedHash,
        outcomeHash: revealed.fair.outcomeHash,
        dice: revealed.dice!
      }).ok,
      true
    );
  });

  test("default rolls use the shared CSPRNG and stay in 1..6", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 80; i += 1) {
      const dice = rollTaiXiuDice();
      assert.equal(dice.length, 3);
      for (const face of dice) {
        assert.equal(face >= 1 && face <= 6, true);
        seen.add(face);
      }
    }
    assert.equal(seen.size >= 4, true);

    const fsm = createTaiXiuSessionFsm({ tableId: tableId("csprng") });
    const hash = fsm.taiXiuSnapshot().fair;
    assert.match(hash.serverSeedHash, /^[0-9a-f]{64}$/);
    assert.match(hash.outcomeHash, /^[0-9a-f]{64}$/);
    fsm.lock();
    fsm.reveal();
    const revealed = fsm.taiXiuSnapshot();
    assert.equal(revealed.dice?.length, 3);
    assert.equal(
      verifyTaiXiuFair({
        serverSeed: revealed.serverSeed!,
        serverSeedHash: hash.serverSeedHash,
        outcomeHash: hash.outcomeHash,
        dice: revealed.dice!
      }).ok,
      true
    );
  });

  test("classifies Bão, Tài, and Xỉu from the TX-T01 table", () => {
    assert.deepEqual(classifyTaiXiu([1, 1, 1]), { sum: 3, bao: true, result: "BAO" });
    assert.deepEqual(classifyTaiXiu([6, 6, 6]), { sum: 18, bao: true, result: "BAO" });
    assert.deepEqual(classifyTaiXiu([1, 2, 3]), { sum: 6, bao: false, result: "XIU" });
    assert.deepEqual(classifyTaiXiu([3, 3, 4]), { sum: 10, bao: false, result: "XIU" });
    assert.deepEqual(classifyTaiXiu([3, 4, 4]), { sum: 11, bao: false, result: "TAI" });
    assert.deepEqual(classifyTaiXiu([5, 6, 6]), { sum: 17, bao: false, result: "TAI" });
    assert.deepEqual(classifyTaiXiu([2, 2, 2]), { sum: 6, bao: true, result: "BAO" });
  });

  test("verification fails when the hash or dice are tampered", () => {
    const dice: TaiXiuDice = [4, 5, 6];
    const seed = "verify-seed";
    const serverSeedHash = hashServerSeed(seed);
    const outcomeHash = taiXiuOutcomeHash(seed, dice);
    assert.equal(verifyTaiXiuFair({ serverSeed: seed, serverSeedHash, outcomeHash, dice }).ok, true);
    assert.equal(
      verifyTaiXiuFair({
        serverSeed: seed,
        serverSeedHash: "00".repeat(32),
        outcomeHash,
        dice
      }).ok,
      false
    );
    assert.equal(
      verifyTaiXiuFair({
        serverSeed: seed,
        serverSeedHash,
        outcomeHash,
        dice: [4, 5, 5]
      }).ok,
      false
    );
  });

  test("a new round publishes a new commitment and keeps the previous faces hidden", () => {
    const entropy = fixedEntropy("round-seed", [2, 3, 4, 5, 6, 1]);
    const fsm = createTaiXiuSessionFsm({ tableId: tableId("next"), entropy });
    const first = fsm.taiXiuSnapshot().fair.outcomeHash;
    fsm.lock();
    fsm.reveal();
    assert.deepEqual(fsm.taiXiuSnapshot().dice, [2, 3, 4]);
    fsm.payout();
    fsm.nextRound();
    const second = fsm.taiXiuSnapshot();
    assert.equal(second.dice, undefined);
    assert.equal(second.serverSeed, undefined);
    assert.notEqual(second.fair.outcomeHash, first);
    fsm.lock();
    fsm.reveal();
    assert.deepEqual(fsm.taiXiuSnapshot().dice, [5, 6, 1]);
  });

  test("house worker opens the Tài Xỉu FSM for tai-xiu", () => {
    const session = createHouseWorkerSession("tai-xiu", tableId("worker"));
    assert.equal(session instanceof TaiXiuSessionFsm, true);
    assert.equal(session instanceof AbstractSessionFsm, true);
  });

  test("dice and FSM sources call the shared CSPRNG and never Math.random", () => {
    const files = ["tai-xiu-dice.ts", "tai-xiu-fsm.ts"].map((name) =>
      readFileSync(join(here, "../src", name), "utf8")
    );
    for (const source of files) {
      assert.equal(source.includes("Math.random"), false);
    }
    assert.equal(files[0].includes("csprngIntInclusive"), true);
    assert.equal(files[0].includes("csprngHex"), true);
    assert.equal(files[0].includes("@casino/shared"), true);
  });
});
