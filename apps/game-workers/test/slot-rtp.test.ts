import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PAYTABLE, REEL_STRIPS } from "../src/slot/math.ts";
import {
  DESIGNED_RTP,
  RTP_TOLERANCE,
  formatSlotRtpReport,
  playPaidRound,
  seededDraw,
  simulateSlotRtp
} from "../src/slot/simulate.ts";
import { FREE_SPIN_CAP } from "../src/slot/features.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const mathSource = readFileSync(join(repoRoot, "apps/game-workers/src/slot/math.ts"), "utf8");
const simulateSource = readFileSync(
  join(repoRoot, "apps/game-workers/src/slot/simulate.ts"),
  "utf8"
);

test("RTP simulator keeps the SL-T01 paytable and reel strips", () => {
  assert.equal(REEL_STRIPS.length, 5);
  assert.equal(PAYTABLE.WILD[5], 1500);
  assert.equal(PAYTABLE.SEVEN[5], 920);
  assert.match(mathSource, /csprngInt\(0, STRIP_LENGTH\)/);
  assert.doesNotMatch(simulateSource, /Math\.random/);
  assert.match(simulateSource, /drawStops/);
  assert.match(simulateSource, /evaluateFeatures/);
  assert.match(simulateSource, /drawBonusPickIndex/);
});

test("seeded paid round stays within the Free Spin cap", () => {
  const draw = seededDraw(7);
  let maxPlayed = 0;
  for (let i = 0; i < 20_000; i += 1) {
    const round = playPaidRound(draw, 50);
    assert.ok(round.freeSpinsPlayed <= FREE_SPIN_CAP);
    assert.equal(round.totalWin, round.paidLineWin + round.paidScatterWin + round.paidBonusWin + round.freeSpinWin);
    if (round.freeSpinsPlayed > maxPlayed) maxPlayed = round.freeSpinsPlayed;
  }
  assert.ok(maxPlayed >= 10);
});

test("short seeded simulation reports RTP, hit rate, and standard deviation", () => {
  const report = simulateSlotRtp({
    paidSpins: 5_000,
    totalBet: 50,
    seed: 42,
    rng: "seeded"
  });
  assert.equal(report.paidSpins, 5_000);
  assert.equal(report.rng, "seeded");
  assert.equal(report.seed, 42);
  assert.ok(report.hitRate > 0 && report.hitRate < 1);
  assert.ok(report.stdDev > 0);
  assert.ok(report.variance > 0);
  assert.equal(report.designedRtp, DESIGNED_RTP);
  assert.equal(RTP_TOLERANCE, 0.005);
  assert.equal(
    report.totalGameWin,
    report.paidLineWin + report.paidScatterWin + report.paidBonusWin + report.freeSpinWin
  );
  const markdown = formatSlotRtpReport(report);
  assert.match(markdown, /Hit rate/);
  assert.match(markdown, /Sample standard deviation/);
  assert.match(markdown, /Measured RTP/);
});

test("same seed repeats the same short simulation", () => {
  const first = simulateSlotRtp({ paidSpins: 1_000, seed: 99, rng: "seeded" });
  const second = simulateSlotRtp({ paidSpins: 1_000, seed: 99, rng: "seeded" });
  assert.equal(first.totalGameWin, second.totalGameWin);
  assert.equal(first.hitCount, second.hitCount);
  assert.equal(first.freeSpinsPlayed, second.freeSpinsPlayed);
});
