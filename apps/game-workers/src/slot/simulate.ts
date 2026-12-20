/**
 * SL-T06 Monte Carlo RTP check for Slot.
 * Scores paid rounds with the SL-T03 math engine and SL-T04 Free Spin / Bonus rules.
 * Virtual coins only. Paytable weights are not changed.
 */
import {
  REEL_COUNT,
  STRIP_LENGTH,
  buildMatrix,
  drawStops,
  lineBetFromTotal
} from "./math.js";
import {
  FREE_SPIN_CAP,
  bonusPrizeXu,
  drawBonusPickIndex,
  evaluateFeatures,
  remainingAfterAward
} from "./features.js";

/** Designed Slot RTP from docs/games/slot.md section 10. */
export const DESIGNED_RTP = 0.96;
/** Game component: line + Scatter + Free Spins + Bonus. */
export const DESIGNED_GAME_RTP = 0.94;
/**
 * Jackpot component. SL-T01 treats the 2% paid-spin contribution as returned
 * to players over the long run. Pool payouts themselves are SL-T05.
 */
export const DESIGNED_JACKPOT_RTP = 0.02;
/** Absolute RTP tolerance from SL-T06: 0.5 percentage points. */
export const RTP_TOLERANCE = 0.005;
export const DEFAULT_PAID_SPINS = 10_000_000;
export const DEFAULT_TOTAL_BET = 50;

export type SlotDraw = {
  drawStops(): number[];
  drawBonusPickIndex(): number;
};

/** Production CSPRNG path: reel stops and Bonus picks from the engine. */
export const csprngDraw: SlotDraw = {
  drawStops,
  drawBonusPickIndex
};

/**
 * Mulberry32 seeded draw. Integers use rejection sampling so 0..31 and Bonus
 * picks stay uniform. Payout math is unchanged.
 */
export function seededDraw(seed: number): SlotDraw {
  if (!Number.isInteger(seed)) {
    throw new Error("seed must be an integer");
  }
  let state = seed >>> 0;

  function nextUint32(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  function nextInt(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
      throw new Error("seeded draw bound must be a positive integer");
    }
    const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
    let value = nextUint32();
    while (value >= limit) {
      value = nextUint32();
    }
    return value % maxExclusive;
  }

  return {
    drawStops() {
      return Array.from({ length: REEL_COUNT }, () => nextInt(STRIP_LENGTH));
    },
    drawBonusPickIndex() {
      return nextInt(5);
    }
  };
}

export type RoundWin = {
  paidLineWin: number;
  paidScatterWin: number;
  paidBonusWin: number;
  freeSpinWin: number;
  totalWin: number;
  freeSpinsPlayed: number;
  hit: boolean;
};

export type SlotRtpReport = {
  paidSpins: number;
  totalBet: number;
  totalStake: number;
  totalGameWin: number;
  paidLineWin: number;
  paidScatterWin: number;
  paidBonusWin: number;
  freeSpinWin: number;
  freeSpinsPlayed: number;
  hitCount: number;
  hitRate: number;
  gameRtp: number;
  jackpotRtp: number;
  measuredRtp: number;
  designedRtp: number;
  rtpDifference: number;
  rtpDifferencePp: number;
  passed: boolean;
  meanReturn: number;
  variance: number;
  stdDev: number;
  rng: "csprng" | "seeded";
  seed: number | null;
};

type Welford = {
  n: number;
  mean: number;
  m2: number;
};

function welfordPush(acc: Welford, value: number): void {
  acc.n += 1;
  const delta = value - acc.mean;
  acc.mean += delta / acc.n;
  acc.m2 += delta * (value - acc.mean);
}

function scoreSpin(
  draw: SlotDraw,
  totalBet: number,
  isFreeSpin: boolean
): { lineWin: number; scatterWin: number; bonusWin: number; freeSpinsAwarded: number } {
  const matrix = buildMatrix(draw.drawStops());
  const result = evaluateFeatures(matrix, totalBet, isFreeSpin);
  const bonusWin = result.bonusTriggered
    ? bonusPrizeXu(draw.drawBonusPickIndex(), totalBet, result.multiplier)
    : 0;
  return {
    lineWin: result.lineWin,
    scatterWin: result.scatterWin,
    bonusWin,
    freeSpinsAwarded: result.freeSpinsAwarded
  };
}

/** One paid spin plus every Free Spin and Bonus it opens, including retriggers. */
export function playPaidRound(draw: SlotDraw, totalBet: number): RoundWin {
  lineBetFromTotal(totalBet);
  const paid = scoreSpin(draw, totalBet, false);
  let remainingFreeSpins = remainingAfterAward(0, 0, paid.freeSpinsAwarded, FREE_SPIN_CAP);
  let playedFreeSpins = 0;
  let freeSpinWin = 0;

  while (remainingFreeSpins > 0) {
    const free = scoreSpin(draw, totalBet, true);
    playedFreeSpins += 1;
    remainingFreeSpins -= 1;
    remainingFreeSpins = remainingAfterAward(
      playedFreeSpins,
      remainingFreeSpins,
      free.freeSpinsAwarded,
      FREE_SPIN_CAP
    );
    freeSpinWin += free.lineWin + free.scatterWin + free.bonusWin;
  }

  const totalWin =
    paid.lineWin + paid.scatterWin + paid.bonusWin + freeSpinWin;
  return {
    paidLineWin: paid.lineWin,
    paidScatterWin: paid.scatterWin,
    paidBonusWin: paid.bonusWin,
    freeSpinWin,
    totalWin,
    freeSpinsPlayed: playedFreeSpins,
    hit: totalWin > 0
  };
}

export type SimulateOptions = {
  paidSpins?: number;
  totalBet?: number;
  draw?: SlotDraw;
  seed?: number | null;
  rng?: "csprng" | "seeded";
  onProgress?: (done: number, total: number) => void;
};

export function simulateSlotRtp(options: SimulateOptions = {}): SlotRtpReport {
  const paidSpins = options.paidSpins ?? DEFAULT_PAID_SPINS;
  const totalBet = options.totalBet ?? DEFAULT_TOTAL_BET;
  if (!Number.isInteger(paidSpins) || paidSpins <= 0) {
    throw new Error("paidSpins must be a positive integer");
  }
  lineBetFromTotal(totalBet);

  const seed = options.seed ?? null;
  const rng = options.rng ?? (seed === null ? "csprng" : "seeded");
  const draw =
    options.draw ?? (rng === "seeded" ? seededDraw(seed ?? 1) : csprngDraw);

  let totalGameWin = 0;
  let paidLineWin = 0;
  let paidScatterWin = 0;
  let paidBonusWin = 0;
  let freeSpinWin = 0;
  let freeSpinsPlayed = 0;
  let hitCount = 0;
  const returns: Welford = { n: 0, mean: 0, m2: 0 };
  const progressEvery = Math.max(1, Math.floor(paidSpins / 10));

  for (let i = 0; i < paidSpins; i += 1) {
    const round = playPaidRound(draw, totalBet);
    totalGameWin += round.totalWin;
    paidLineWin += round.paidLineWin;
    paidScatterWin += round.paidScatterWin;
    paidBonusWin += round.paidBonusWin;
    freeSpinWin += round.freeSpinWin;
    freeSpinsPlayed += round.freeSpinsPlayed;
    if (round.hit) hitCount += 1;
    welfordPush(returns, round.totalWin / totalBet);
    if (options.onProgress && (i + 1) % progressEvery === 0) {
      options.onProgress(i + 1, paidSpins);
    }
  }

  const totalStake = paidSpins * totalBet;
  const gameRtp = totalGameWin / totalStake;
  const jackpotRtp = DESIGNED_JACKPOT_RTP;
  const measuredRtp = gameRtp + jackpotRtp;
  const rtpDifference = measuredRtp - DESIGNED_RTP;
  const variance = returns.n > 1 ? returns.m2 / (returns.n - 1) : 0;

  return {
    paidSpins,
    totalBet,
    totalStake,
    totalGameWin,
    paidLineWin,
    paidScatterWin,
    paidBonusWin,
    freeSpinWin,
    freeSpinsPlayed,
    hitCount,
    hitRate: hitCount / paidSpins,
    gameRtp,
    jackpotRtp,
    measuredRtp,
    designedRtp: DESIGNED_RTP,
    rtpDifference,
    rtpDifferencePp: rtpDifference * 100,
    passed: Math.abs(rtpDifference) <= RTP_TOLERANCE,
    meanReturn: returns.mean,
    variance,
    stdDev: Math.sqrt(variance),
    rng,
    seed: rng === "seeded" ? (seed ?? 1) : null
  };
}

function pct(value: number, digits = 4): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatSlotRtpReport(report: SlotRtpReport): string {
  const verdict = report.passed ? "PASS" : "FAIL";
  const rngLine =
    report.rng === "seeded"
      ? `seeded Mulberry32, seed ${report.seed}`
      : "engine CSPRNG (`drawStops` / `drawBonusPickIndex`)";
  const component = (win: number) => pct(win / report.totalStake);

  return `# SL-T06 Slot Monte Carlo RTP report

Virtual coins only. Xu is not real money. Paytable weights were not changed.

## Run

| Field | Value |
|---|---|
| Paid spins | ${report.paidSpins.toLocaleString("en-US")} |
| \`total_bet\` | ${report.totalBet} xu |
| Total stake | ${report.totalStake.toLocaleString("en-US")} xu |
| RNG | ${rngLine} |
| Free Spins played | ${report.freeSpinsPlayed.toLocaleString("en-US")} |

RTP uses the SL-T01 formula. Free Spins are in the numerator and not in the denominator:

\`RTP = (line + Scatter + Bonus + Free Spins + jackpot component) / paid-spin stake\`

The jackpot component is the designed 2% contribution return from \`docs/games/slot.md\` section 10. Live jackpot pools are SL-T05 and are not rolled here.

## RTP

| Measure | Value |
|---|---|
| Paid line RTP | ${component(report.paidLineWin)} |
| Paid Scatter RTP | ${component(report.paidScatterWin)} |
| Paid Bonus RTP | ${component(report.paidBonusWin)} |
| Free Spin RTP | ${component(report.freeSpinWin)} |
| Game RTP (line + Scatter + Bonus + Free Spins) | ${pct(report.gameRtp)} |
| Jackpot component | ${pct(report.jackpotRtp)} |
| Measured RTP | ${pct(report.measuredRtp)} |
| Designed RTP | ${pct(report.designedRtp)} |
| Difference | ${report.rtpDifferencePp.toFixed(4)} percentage points |
| Tolerance | 0.5 percentage points |
| Verdict | **${verdict}** |

Pass requires \`|measured RTP - 96%| <= 0.5\` percentage points.

## Variance

Figures below are for the game return multiple \`round_win / total_bet\` on each paid round, including Free Spins and Bonus from that round. Jackpot is a constant 2% add-on and is not in this variance.

| Measure | Value |
|---|---|
| Hit rate | ${pct(report.hitRate)} |
| Mean game return | ${report.meanReturn.toFixed(6)} |
| Sample variance | ${report.variance.toFixed(6)} |
| Sample standard deviation | ${report.stdDev.toFixed(6)} |
`;
}
