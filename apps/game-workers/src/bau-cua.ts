import { randomInt } from "node:crypto";
import {
  AbstractSessionFsm,
  isSessionPhase,
  type SessionFsmOptions,
  type SessionPhase,
  type SessionSnapshot
} from "./session-fsm.js";

/** Six mascot faces. Index is the CSPRNG value in 0..5. */
export const BAU_CUA_FACES = ["BAU", "CUA", "TOM", "CA", "GA", "NAI"] as const;
export type BauCuaFaceName = (typeof BAU_CUA_FACES)[number];
export type BauCuaFace = 0 | 1 | 2 | 3 | 4 | 5;
export type BauCuaDice = readonly [BauCuaFace, BauCuaFace, BauCuaFace];

export const BAU_CUA_MULTIPLIERS = [1, 2, 3, 5] as const;
export type BauCuaMultiplier = (typeof BAU_CUA_MULTIPLIERS)[number];

/** Spec BCU-T01: bau_cua.multiplier_enabled defaults to true. */
export const DEFAULT_BAU_CUA_MULTIPLIER_ENABLED = true;

/**
 * Weighted table, total weight 1_000.
 * roll 0..939 -> 1, 940..984 -> 2, 985..996 -> 3, 997..999 -> 5.
 */
export const BAU_CUA_MULTIPLIER_ROLL_MAX = 1000;
export const BAU_CUA_MULTIPLIER_TABLE = [
  { multiplier: 1, from: 0, to: 939 },
  { multiplier: 2, from: 940, to: 984 },
  { multiplier: 3, from: 985, to: 996 },
  { multiplier: 5, from: 997, to: 999 }
] as const;

export type BauCuaRng = {
  /** Uniform integer in [minInclusive, maxExclusive). Must be a CSPRNG in production. */
  int(minInclusive: number, maxExclusive: number): number;
};

export const csprng: BauCuaRng = {
  int(minInclusive, maxExclusive) {
    return randomInt(minInclusive, maxExclusive);
  }
};

export type BauCuaErrorCode = "OUTCOME_HIDDEN" | "INVALID_RNG" | "INVALID_MULTIPLIER_ROLL";

export class BauCuaError extends Error {
  readonly code: BauCuaErrorCode;

  constructor(code: BauCuaErrorCode, message: string) {
    super(message);
    this.name = "BauCuaError";
    this.code = code;
  }
}

export type BauCuaConfig = {
  multiplierEnabled: boolean;
};

export type BauCuaOutcome = {
  dice: BauCuaDice;
  faces: readonly [BauCuaFaceName, BauCuaFaceName, BauCuaFaceName];
  counts: Readonly<Record<BauCuaFace, number>>;
  multiplier: BauCuaMultiplier;
  multiplierEnabled: boolean;
  multiplierRoll: number | null;
};

export type BauCuaSessionOptions = {
  tableId: string;
  sessionId?: string;
  multiplierEnabled?: boolean;
  rng?: BauCuaRng;
  phase?: SessionPhase;
  round?: number;
  /** Internal restore of the committed round. Never send this to clients. */
  outcome?: BauCuaOutcome;
};

/** Persistence-only session state. Includes hidden dice until the table store reloads. */
export type BauCuaPersistedSession = {
  sessionId: string;
  tableId: string;
  phase: SessionPhase;
  round: number;
  multiplierEnabled: boolean;
  outcome: BauCuaOutcome;
};

/** Client-safe session view. Dice and M stay null until REVEALING. */
export type BauCuaPublicSnapshot = SessionSnapshot & {
  multiplierEnabled: boolean;
  outcome: BauCuaOutcome | null;
};

export function isBauCuaFace(value: number): value is BauCuaFace {
  return Number.isInteger(value) && value >= 0 && value <= 5;
}

export function faceName(face: BauCuaFace): BauCuaFaceName {
  return BAU_CUA_FACES[face];
}

export function countFaces(dice: BauCuaDice): Record<BauCuaFace, number> {
  const counts: Record<BauCuaFace, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const face of dice) counts[face] += 1;
  return counts;
}

export function multiplierFromRoll(roll: number): BauCuaMultiplier {
  if (!Number.isInteger(roll) || roll < 0 || roll >= BAU_CUA_MULTIPLIER_ROLL_MAX) {
    throw new BauCuaError(
      "INVALID_MULTIPLIER_ROLL",
      `Multiplier roll must be an integer in 0..${BAU_CUA_MULTIPLIER_ROLL_MAX - 1}`
    );
  }
  for (const row of BAU_CUA_MULTIPLIER_TABLE) {
    if (roll >= row.from && roll <= row.to) return row.multiplier;
  }
  throw new BauCuaError("INVALID_MULTIPLIER_ROLL", `Unmapped multiplier roll ${roll}`);
}

function requireRngValue(value: number, minInclusive: number, maxExclusive: number): number {
  if (!Number.isInteger(value) || value < minInclusive || value >= maxExclusive) {
    throw new BauCuaError(
      "INVALID_RNG",
      `RNG value ${String(value)} is outside [${minInclusive}, ${maxExclusive})`
    );
  }
  return value;
}

export function rollFace(rng: BauCuaRng = csprng): BauCuaFace {
  const value = requireRngValue(rng.int(0, 6), 0, 6);
  return value as BauCuaFace;
}

export function rollDice(rng: BauCuaRng = csprng): BauCuaDice {
  return [rollFace(rng), rollFace(rng), rollFace(rng)];
}

export function rollMultiplier(
  enabled: boolean,
  rng: BauCuaRng = csprng
): { multiplier: BauCuaMultiplier; roll: number | null } {
  if (!enabled) return { multiplier: 1, roll: null };
  const roll = requireRngValue(rng.int(0, BAU_CUA_MULTIPLIER_ROLL_MAX), 0, BAU_CUA_MULTIPLIER_ROLL_MAX);
  return { multiplier: multiplierFromRoll(roll), roll };
}

export function commitRoundOutcome(
  config: BauCuaConfig,
  rng: BauCuaRng = csprng
): BauCuaOutcome {
  const dice = rollDice(rng);
  const bonus = rollMultiplier(config.multiplierEnabled, rng);
  return {
    dice,
    faces: [faceName(dice[0]), faceName(dice[1]), faceName(dice[2])],
    counts: countFaces(dice),
    multiplier: bonus.multiplier,
    multiplierEnabled: config.multiplierEnabled,
    multiplierRoll: bonus.roll
  };
}

function sessionOptions(options: BauCuaSessionOptions): SessionFsmOptions {
  return {
    game: "bau-cua",
    tableId: options.tableId,
    sessionId: options.sessionId,
    phase: options.phase,
    round: options.round
  };
}

function requireOutcome(outcome: BauCuaOutcome): BauCuaOutcome {
  if (!outcome || !Array.isArray(outcome.dice) || outcome.dice.length !== 3) {
    throw new BauCuaError("INVALID_RNG", "Persisted Bầu Cua outcome is missing three dice");
  }
  for (const face of outcome.dice) {
    if (!isBauCuaFace(face)) {
      throw new BauCuaError("INVALID_RNG", "Persisted Bầu Cua dice must be faces 0..5");
    }
  }
  return outcome;
}

/**
 * Bầu Cua session. Inherits the shared house lifecycle
 * BETTING -> LOCKING -> REVEALING -> PAYOUT.
 *
 * Spec SHAKING is the commit step at the start of each round, before bets open:
 * three CSPRNG faces in 0..5, plus bonus M when multiplier config is on.
 * Faces and M stay hidden until REVEALING.
 */
export class BauCuaSessionFsm extends AbstractSessionFsm {
  readonly config: BauCuaConfig;
  readonly #rng: BauCuaRng;
  #outcome: BauCuaOutcome;

  constructor(options: BauCuaSessionOptions) {
    super(sessionOptions(options));
    this.config = {
      multiplierEnabled: options.multiplierEnabled ?? DEFAULT_BAU_CUA_MULTIPLIER_ENABLED
    };
    this.#rng = options.rng ?? csprng;
    this.#outcome = options.outcome ? requireOutcome(options.outcome) : commitRoundOutcome(this.config, this.#rng);
  }

  isOutcomeRevealed(): boolean {
    const phase = this.getPhase();
    return phase === "REVEALING" || phase === "PAYOUT";
  }

  /** Public result. Throws while the round is still hidden. */
  getRevealedOutcome(): BauCuaOutcome {
    if (!this.isOutcomeRevealed()) {
      throw new BauCuaError(
        "OUTCOME_HIDDEN",
        "Bầu Cua dice and multiplier stay hidden until REVEALING"
      );
    }
    return this.#outcome;
  }

  /**
   * Snapshot for clients and logs. Never includes the committed dice or M
   * before REVEALING. Call this instead of serializing the FSM instance.
   */
  publicSnapshot(): BauCuaPublicSnapshot {
    return {
      ...this.snapshot(),
      multiplierEnabled: this.config.multiplierEnabled,
      outcome: this.isOutcomeRevealed() ? this.#outcome : null
    };
  }

  toJSON(): BauCuaPublicSnapshot {
    return this.publicSnapshot();
  }

  /**
   * Store-only snapshot. Includes the committed dice and M while they are
   * still hidden from clients. Do not send or JSON.stringify this to clients.
   */
  persistState(): BauCuaPersistedSession {
    const phase = this.getPhase();
    if (!isSessionPhase(phase)) {
      throw new BauCuaError("INVALID_RNG", "Bầu Cua session phase is invalid");
    }
    return {
      sessionId: this.sessionId,
      tableId: this.tableId,
      phase,
      round: this.getRound(),
      multiplierEnabled: this.config.multiplierEnabled,
      outcome: this.#outcome
    };
  }

  protected override onPhaseEntered(phase: SessionPhase, previous: SessionPhase): void {
    if (phase === "BETTING" && previous === "PAYOUT") {
      this.#outcome = commitRoundOutcome(this.config, this.#rng);
    }
  }
}

export function createBauCuaSessionFsm(options: BauCuaSessionOptions): BauCuaSessionFsm {
  return new BauCuaSessionFsm(options);
}
