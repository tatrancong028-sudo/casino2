/**
 * SL-T04 Slot features: Scatter / Free Spins, hệ số Free Spin, Bonus mini-game.
 * Uses the SL-T03 math engine. Virtual coins only. Spin API and jackpot are SL-T05.
 */
import { csprngInt } from "@casino/shared";
import {
  evaluatePaylines,
  lineBetFromTotal,
  type PaylineResult,
  type SlotMatrix,
  type SlotSymbol
} from "./math.js";

export const FREE_SPIN_MULTIPLIER = 2;
export const PAID_SPIN_MULTIPLIER = 1;
export const FREE_SPIN_CAP = 50;
export const BONUS_TRIGGER_COUNT = 3;
export const SCATTER_TRIGGER_COUNT = 3;
export const BONUS_PRIZE_MULTIPLES = [5, 8, 10, 12, 20] as const;

export type ScatterAward = {
  payMultiple: number;
  freeSpins: number;
};

/** Scatter count 3/4/5 → trả Scatter (bội total_bet) và Free Spins cộng thêm. */
export const SCATTER_AWARDS: Readonly<Record<3 | 4 | 5, ScatterAward>> = {
  3: { payMultiple: 2, freeSpins: 10 },
  4: { payMultiple: 10, freeSpins: 15 },
  5: { payMultiple: 50, freeSpins: 20 }
};

export type FeatureSpinResult = {
  totalBet: number;
  lineBet: number;
  isFreeSpin: boolean;
  multiplier: number;
  lines: PaylineResult;
  lineWin: number;
  scatterCount: number;
  scatterWin: number;
  freeSpinsAwarded: number;
  bonusCount: number;
  bonusTriggered: boolean;
  winBeforeBonus: number;
};

export function countSymbol(matrix: SlotMatrix, symbol: SlotSymbol): number {
  let count = 0;
  for (const row of matrix) {
    for (const cell of row) {
      if (cell === symbol) count += 1;
    }
  }
  return count;
}

export function scatterAwardFor(count: number): ScatterAward | null {
  if (count === 3 || count === 4 || count === 5) {
    return SCATTER_AWARDS[count];
  }
  return null;
}

export function featureMultiplier(isFreeSpin: boolean): number {
  return isFreeSpin ? FREE_SPIN_MULTIPLIER : PAID_SPIN_MULTIPLIER;
}

/**
 * Chấm line bằng engine SL-T03, rồi áp Scatter, Free Spins và cờ Bonus.
 * Thắng line và Scatter nhân hệ số Free Spins khi lượt đang là Free Spin.
 */
export function evaluateFeatures(
  matrix: SlotMatrix,
  totalBet: number,
  isFreeSpin: boolean
): FeatureSpinResult {
  lineBetFromTotal(totalBet);
  const lines = evaluatePaylines(matrix, totalBet);
  const multiplier = featureMultiplier(isFreeSpin);
  const scatterCount = countSymbol(matrix, "SCATTER");
  const bonusCount = countSymbol(matrix, "BONUS");
  const award = scatterAwardFor(scatterCount);
  const lineWin = lines.totalWin * multiplier;
  const scatterWin = award ? award.payMultiple * totalBet * multiplier : 0;
  const freeSpinsAwarded = award ? award.freeSpins : 0;

  return {
    totalBet,
    lineBet: lines.lineBet,
    isFreeSpin,
    multiplier,
    lines,
    lineWin,
    scatterCount,
    scatterWin,
    freeSpinsAwarded,
    bonusCount,
    bonusTriggered: bonusCount >= BONUS_TRIGGER_COUNT,
    winBeforeBonus: lineWin + scatterWin
  };
}

/** Một lần chọn đều trong 5 mức Bonus. */
export function drawBonusPickIndex(): number {
  return csprngInt(0, BONUS_PRIZE_MULTIPLES.length);
}

export function bonusPrizeXu(
  pickIndex: number,
  totalBet: number,
  multiplier: number
): number {
  const prize = BONUS_PRIZE_MULTIPLES[pickIndex];
  if (prize === undefined) {
    throw new Error(`bonus pick index must be 0..${BONUS_PRIZE_MULTIPLES.length - 1}`);
  }
  if (!Number.isInteger(totalBet) || totalBet <= 0) {
    throw new Error("total_bet must be a positive integer xu amount");
  }
  if (!Number.isInteger(multiplier) || multiplier < 1) {
    throw new Error("bonus multiplier must be a positive integer");
  }
  return prize * totalBet * multiplier;
}

/** Số Free Spin còn lại sau retrigger, không vượt quá cap 50 lượt đã chơi + còn lại. */
export function remainingAfterAward(
  playedFreeSpins: number,
  remainingFreeSpins: number,
  awarded: number,
  cap: number = FREE_SPIN_CAP
): number {
  if (playedFreeSpins >= cap) return 0;
  const room = cap - playedFreeSpins;
  return Math.min(remainingFreeSpins + awarded, room);
}
