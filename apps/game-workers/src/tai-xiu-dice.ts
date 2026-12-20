import { createHash } from "node:crypto";
import {
  csprngHex,
  csprngIntInclusive,
  hashServerSeed,
  hashesEqual,
  SERVER_SEED_BYTES
} from "@casino/shared";

export const TAI_XIU_DICE_COUNT = 3;
export const TAI_XIU_DIE_MIN = 1;
export const TAI_XIU_DIE_MAX = 6;

export type TaiXiuDie = 1 | 2 | 3 | 4 | 5 | 6;
export type TaiXiuDice = readonly [TaiXiuDie, TaiXiuDie, TaiXiuDie];
export type TaiXiuResult = "BAO" | "TAI" | "XIU";

export type TaiXiuEntropy = {
  serverSeed: () => string;
  die: () => number;
};

export const csprngTaiXiuEntropy: TaiXiuEntropy = {
  serverSeed: () => csprngHex(SERVER_SEED_BYTES),
  die: () => csprngIntInclusive(TAI_XIU_DIE_MIN, TAI_XIU_DIE_MAX)
};

export type TaiXiuRoll = {
  serverSeed: string;
  serverSeedHash: string;
  outcomeHash: string;
  dice: TaiXiuDice;
  sum: number;
  bao: boolean;
  result: TaiXiuResult;
};

export function isTaiXiuDie(value: number): value is TaiXiuDie {
  return Number.isInteger(value) && value >= TAI_XIU_DIE_MIN && value <= TAI_XIU_DIE_MAX;
}

export function requireTaiXiuDie(value: number): TaiXiuDie {
  if (!isTaiXiuDie(value)) {
    throw new Error(`Tai Xiu die must be an integer from ${TAI_XIU_DIE_MIN} to ${TAI_XIU_DIE_MAX}`);
  }
  return value;
}

/** Three independent faces in 1..6. Default entropy is the shared CSPRNG. */
export function rollTaiXiuDice(entropy: TaiXiuEntropy = csprngTaiXiuEntropy): TaiXiuDice {
  return [
    requireTaiXiuDie(entropy.die()),
    requireTaiXiuDie(entropy.die()),
    requireTaiXiuDie(entropy.die())
  ];
}

export function taiXiuSum(dice: TaiXiuDice): number {
  return dice[0] + dice[1] + dice[2];
}

export function isTaiXiuBao(dice: TaiXiuDice): boolean {
  return dice[0] === dice[1] && dice[1] === dice[2];
}

export function classifyTaiXiu(dice: TaiXiuDice): {
  sum: number;
  bao: boolean;
  result: TaiXiuResult;
} {
  const sum = taiXiuSum(dice);
  const bao = isTaiXiuBao(dice);
  if (bao) return { sum, bao, result: "BAO" };
  if (sum >= 4 && sum <= 10) return { sum, bao, result: "XIU" };
  return { sum, bao, result: "TAI" };
}

/**
 * Provably fair hash of the committed faces.
 * Published at round open; dice stay hidden until REVEAL.
 */
export function taiXiuOutcomeHash(serverSeed: string, dice: TaiXiuDice): string {
  return createHash("sha256")
    .update(`${serverSeed}:${dice[0]}:${dice[1]}:${dice[2]}`, "utf8")
    .digest("hex");
}

export function commitTaiXiuRoll(entropy: TaiXiuEntropy = csprngTaiXiuEntropy): TaiXiuRoll {
  const serverSeed = entropy.serverSeed();
  const dice = rollTaiXiuDice(entropy);
  const classified = classifyTaiXiu(dice);
  return {
    serverSeed,
    serverSeedHash: hashServerSeed(serverSeed),
    outcomeHash: taiXiuOutcomeHash(serverSeed, dice),
    dice,
    ...classified
  };
}

export type TaiXiuFairVerifyInput = {
  serverSeed: string;
  serverSeedHash: string;
  outcomeHash: string;
  dice: TaiXiuDice;
};

export function verifyTaiXiuFair(input: TaiXiuFairVerifyInput): { ok: boolean; reason?: string } {
  try {
    const expectedSeedHash = hashServerSeed(input.serverSeed);
    if (!hashesEqual(expectedSeedHash, input.serverSeedHash)) {
      return { ok: false, reason: "server seed does not match published hash" };
    }
    for (const face of input.dice) requireTaiXiuDie(face);
    const expectedOutcome = taiXiuOutcomeHash(input.serverSeed, input.dice);
    if (!hashesEqual(expectedOutcome, input.outcomeHash)) {
      return { ok: false, reason: "dice do not match published outcome hash" };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "invalid verify input"
    };
  }
}
