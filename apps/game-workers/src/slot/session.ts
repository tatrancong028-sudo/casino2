/**
 * SL-T04 Free Spin / Bonus session.
 * Persist remaining spins and multiplier so a returning player resumes the same series.
 * Wallet lock, jackpot, and the public Spin API stay in SL-T05.
 */
import { randomUUID } from "node:crypto";
import { generateMatrix, lineBetFromTotal, type SlotMatrix } from "./math.js";
import {
  BONUS_PRIZE_MULTIPLES,
  FREE_SPIN_CAP,
  FREE_SPIN_MULTIPLIER,
  PAID_SPIN_MULTIPLIER,
  bonusPrizeXu,
  drawBonusPickIndex,
  evaluateFeatures,
  remainingAfterAward,
  type FeatureSpinResult
} from "./features.js";
import {
  cloneFeatureState,
  seriesStillOpen,
  type PendingBonus,
  type SlotFeatureState,
  type SlotFeatureStore
} from "./store.js";

export class SlotFeatureError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 409) {
    super(message);
    this.name = "SlotFeatureError";
    this.statusCode = statusCode;
  }
}

export type PaidSpinInput = {
  userId: string;
  totalBet: number;
  handId?: string;
  matrix?: SlotMatrix;
};

export type FreeSpinInput = {
  userId: string;
  matrix?: SlotMatrix;
};

export type BonusResolveInput = {
  userId: string;
  pickIndex?: number;
};

export type SlotFeaturePlay = {
  handId: string;
  result: FeatureSpinResult;
  state: SlotFeatureState | null;
};

export type SlotBonusPlay = {
  state: SlotFeatureState | null;
  pickIndex: number;
  prizeXu: number;
  multiplier: number;
};

function nowIso(): string {
  return new Date().toISOString();
}

function openBonus(totalBet: number, multiplier: number): PendingBonus {
  return {
    prizeMultiples: [...BONUS_PRIZE_MULTIPLES],
    multiplier,
    totalBet,
    resolved: false,
    pickIndex: null,
    prizeXu: null
  };
}

function requireUser(userId: string): void {
  if (!userId) throw new SlotFeatureError("userId is required", 400);
}

export class SlotFeatureSession {
  readonly #store: SlotFeatureStore;

  constructor(store: SlotFeatureStore) {
    this.#store = store;
  }

  async resume(userId: string): Promise<SlotFeatureState | null> {
    requireUser(userId);
    const state = await this.#store.get(userId);
    if (!state || !seriesStillOpen(state)) return null;
    return cloneFeatureState(state);
  }

  async playPaidSpin(input: PaidSpinInput): Promise<SlotFeaturePlay> {
    requireUser(input.userId);
    lineBetFromTotal(input.totalBet);
    const existing = await this.resume(input.userId);
    if (existing) {
      throw new SlotFeatureError("free spins still open; resume the current series");
    }

    const handId = input.handId ?? randomUUID();
    const matrix = input.matrix ?? generateMatrix().matrix;
    const result = evaluateFeatures(matrix, input.totalBet, false);

    if (result.freeSpinsAwarded === 0 && !result.bonusTriggered) {
      return { handId, result, state: null };
    }

    const state: SlotFeatureState = {
      userId: input.userId,
      handId,
      totalBet: input.totalBet,
      remainingFreeSpins: remainingAfterAward(0, 0, result.freeSpinsAwarded, FREE_SPIN_CAP),
      playedFreeSpins: 0,
      unpaidWin: 0,
      multiplier: result.freeSpinsAwarded > 0 ? FREE_SPIN_MULTIPLIER : PAID_SPIN_MULTIPLIER,
      freeSpinCap: FREE_SPIN_CAP,
      pendingBonus: result.bonusTriggered ? openBonus(input.totalBet, result.multiplier) : null,
      updatedAt: nowIso()
    };
    await this.#store.put(state);
    return { handId, result, state: cloneFeatureState(state) };
  }

  async playFreeSpin(input: FreeSpinInput): Promise<SlotFeaturePlay> {
    requireUser(input.userId);
    const current = await this.resume(input.userId);
    if (!current) {
      throw new SlotFeatureError("no free-spin series to resume", 404);
    }
    if (current.pendingBonus && !current.pendingBonus.resolved) {
      throw new SlotFeatureError("resolve the pending bonus before the next free spin");
    }
    if (current.remainingFreeSpins <= 0) {
      throw new SlotFeatureError("no free spins remaining");
    }

    const matrix = input.matrix ?? generateMatrix().matrix;
    const result = evaluateFeatures(matrix, current.totalBet, true);
    const playedFreeSpins = current.playedFreeSpins + 1;
    let remainingFreeSpins = current.remainingFreeSpins - 1;
    remainingFreeSpins = remainingAfterAward(
      playedFreeSpins,
      remainingFreeSpins,
      result.freeSpinsAwarded,
      current.freeSpinCap
    );

    const next: SlotFeatureState = {
      ...current,
      remainingFreeSpins,
      playedFreeSpins,
      unpaidWin: current.unpaidWin + result.winBeforeBonus,
      multiplier: current.multiplier,
      pendingBonus: result.bonusTriggered
        ? openBonus(current.totalBet, result.multiplier)
        : null,
      updatedAt: nowIso()
    };

    if (!seriesStillOpen(next)) {
      await this.#store.delete(current.userId);
      return { handId: current.handId, result, state: null };
    }

    await this.#store.put(next);
    return { handId: current.handId, result, state: cloneFeatureState(next) };
  }

  async resolveBonus(input: BonusResolveInput): Promise<SlotBonusPlay> {
    requireUser(input.userId);
    const current = await this.resume(input.userId);
    if (!current?.pendingBonus || current.pendingBonus.resolved) {
      throw new SlotFeatureError("no pending bonus to resolve", 404);
    }

    const pickIndex = input.pickIndex ?? drawBonusPickIndex();
    const prizeXu = bonusPrizeXu(
      pickIndex,
      current.pendingBonus.totalBet,
      current.pendingBonus.multiplier
    );
    const pendingBonus: PendingBonus = {
      ...current.pendingBonus,
      resolved: true,
      pickIndex,
      prizeXu
    };
    const next: SlotFeatureState = {
      ...current,
      unpaidWin: current.unpaidWin + prizeXu,
      pendingBonus,
      updatedAt: nowIso()
    };

    if (next.remainingFreeSpins <= 0) {
      await this.#store.delete(current.userId);
      return {
        state: null,
        pickIndex,
        prizeXu,
        multiplier: pendingBonus.multiplier
      };
    }

    // Keep resolved bonus on the open series so a reload can show the same prize.
    await this.#store.put(next);
    return {
      state: cloneFeatureState(next),
      pickIndex,
      prizeXu,
      multiplier: pendingBonus.multiplier
    };
  }
}
