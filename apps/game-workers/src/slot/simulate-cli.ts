/**
 * SL-T06 CLI: Monte Carlo Slot RTP and variance report.
 * Usage:
 *   node --import tsx apps/game-workers/src/slot/simulate-cli.ts
 *   node --import tsx apps/game-workers/src/slot/simulate-cli.ts --spins 10000000 --seed 20261220
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_PAID_SPINS,
  DEFAULT_TOTAL_BET,
  formatSlotRtpReport,
  simulateSlotRtp
} from "./simulate.js";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

const paidSpins = parsePositiveInt(argValue("--spins"), DEFAULT_PAID_SPINS, "--spins");
const totalBet = parsePositiveInt(argValue("--total-bet"), DEFAULT_TOTAL_BET, "--total-bet");
const seedRaw = argValue("--seed");
const seed = seedRaw === undefined ? null : Number(seedRaw);
if (seed !== null && !Number.isInteger(seed)) {
  throw new Error("--seed must be an integer");
}
const outPath = resolve(
  argValue("--out") ?? "docs/games/slot-rtp-report.md"
);
const jsonPath = argValue("--json") ? resolve(argValue("--json")!) : null;

const started = Date.now();
const report = simulateSlotRtp({
  paidSpins,
  totalBet,
  seed,
  rng: seed === null ? "csprng" : "seeded",
  onProgress(done, total) {
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    console.error(`slot rtp ${done}/${total} after ${elapsed}s`);
  }
});
const elapsedMs = Date.now() - started;
const markdown = `${formatSlotRtpReport(report)}\nElapsed: ${(elapsedMs / 1000).toFixed(1)}s\n`;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, markdown);
if (jsonPath) {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify({ ...report, elapsedMs }, null, 2)}\n`);
}

console.log(markdown);
if (!report.passed) {
  process.exitCode = 1;
}
