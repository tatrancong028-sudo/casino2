import {
  AbstractSessionFsm,
  legalNextPhase,
  type SessionFsmOptions,
  type SessionPhase,
  type SessionSnapshot,
  type SessionTransition
} from "./session-fsm.js";
import {
  commitTaiXiuRoll,
  csprngTaiXiuEntropy,
  type TaiXiuDice,
  type TaiXiuEntropy,
  type TaiXiuResult,
  type TaiXiuRoll
} from "./tai-xiu-dice.js";

/** TX-T01 / TX-T03: one Tài Xỉu round is 60s. */
export const TAI_XIU_BETTING_MS = 45_000;
export const TAI_XIU_BALANCING_MS = 5_000;
export const TAI_XIU_REVEAL_MS = 10_000;
export const TAI_XIU_ROUND_MS = 60_000;

/**
 * Map Tài Xỉu windows onto the shared CORE-T27 lifecycle.
 * Balance is LOCKING. Reveal 10s is REVEALING; PAYOUT is the settlement tick at 60.000s.
 */
export const TAI_XIU_PHASE_MS: Record<SessionPhase, number> = {
  BETTING: TAI_XIU_BETTING_MS,
  LOCKING: TAI_XIU_BALANCING_MS,
  REVEALING: TAI_XIU_REVEAL_MS,
  PAYOUT: 0
};

export const TAI_XIU_PHASES = ["BETTING", "BALANCING", "REVEAL"] as const;
export type TaiXiuPhase = (typeof TAI_XIU_PHASES)[number];

export type TaiXiuDurations = {
  bettingMs: number;
  balancingMs: number;
  revealMs: number;
};

export const DEFAULT_TAI_XIU_DURATIONS: TaiXiuDurations = {
  bettingMs: TAI_XIU_BETTING_MS,
  balancingMs: TAI_XIU_BALANCING_MS,
  revealMs: TAI_XIU_REVEAL_MS
};

export type TaiXiuPublicFair = {
  serverSeedHash: string;
  outcomeHash: string;
};

export type TaiXiuReveal = TaiXiuPublicFair & {
  dice: TaiXiuDice;
  sum: number;
  bao: boolean;
  result: TaiXiuResult;
  serverSeed: string;
};

export type TaiXiuSnapshot = SessionSnapshot & {
  taiXiuPhase: TaiXiuPhase;
  phaseDurationMs: number;
  remainingMs: number;
  roundDurationMs: number;
  fair: TaiXiuPublicFair;
  dice?: TaiXiuDice;
  sum?: number;
  bao?: boolean;
  result?: TaiXiuResult;
  serverSeed?: string;
};

export type TaiXiuSessionOptions = Omit<SessionFsmOptions, "game"> & {
  now?: () => number;
  entropy?: TaiXiuEntropy;
  durations?: Partial<TaiXiuDurations>;
};

export function taiXiuPhaseOf(phase: SessionPhase): TaiXiuPhase {
  if (phase === "BETTING") return "BETTING";
  if (phase === "LOCKING") return "BALANCING";
  return "REVEAL";
}

export function resolveTaiXiuDurations(overrides: Partial<TaiXiuDurations> = {}): TaiXiuDurations {
  const durations: TaiXiuDurations = {
    bettingMs: overrides.bettingMs ?? DEFAULT_TAI_XIU_DURATIONS.bettingMs,
    balancingMs: overrides.balancingMs ?? DEFAULT_TAI_XIU_DURATIONS.balancingMs,
    revealMs: overrides.revealMs ?? DEFAULT_TAI_XIU_DURATIONS.revealMs
  };
  for (const [key, value] of Object.entries(durations)) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`Tai Xiu ${key} must be a non-negative integer millisecond`);
    }
  }
  const total = durations.bettingMs + durations.balancingMs + durations.revealMs;
  if (total !== TAI_XIU_ROUND_MS) {
    throw new Error(`Tai Xiu round must last ${TAI_XIU_ROUND_MS} ms, got ${total}`);
  }
  return durations;
}

function phaseDurationMs(phase: SessionPhase, durations: TaiXiuDurations): number {
  if (phase === "BETTING") return durations.bettingMs;
  if (phase === "LOCKING") return durations.balancingMs;
  if (phase === "REVEALING") return durations.revealMs;
  return 0;
}

/**
 * Tài Xỉu session FSM. Inherits the shared house lifecycle and adds
 * 45s / 5s / 10s timings plus a CSPRNG roll committed by a Provably Fair hash.
 */
export class TaiXiuSessionFsm extends AbstractSessionFsm {
  readonly durations: TaiXiuDurations;
  private readonly nowFn: () => number;
  private readonly entropy: TaiXiuEntropy;
  private phaseStartedAt: number;
  private roll: TaiXiuRoll;
  private facesPublic = false;
  private seedPublic = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: TaiXiuSessionOptions) {
    super({
      game: "tai-xiu",
      tableId: options.tableId,
      sessionId: options.sessionId
    });
    this.durations = resolveTaiXiuDurations(options.durations);
    this.nowFn = options.now ?? Date.now;
    this.entropy = options.entropy ?? csprngTaiXiuEntropy;
    this.phaseStartedAt = this.nowFn();
    this.roll = commitTaiXiuRoll(this.entropy);
  }

  remainingMs(now = this.nowFn()): number {
    const elapsed = Math.max(0, now - this.phaseStartedAt);
    return Math.max(0, phaseDurationMs(this.getPhase(), this.durations) - elapsed);
  }

  taiXiuSnapshot(now = this.nowFn()): TaiXiuSnapshot {
    const snapshot: TaiXiuSnapshot = {
      ...this.snapshot(),
      taiXiuPhase: taiXiuPhaseOf(this.getPhase()),
      phaseDurationMs: phaseDurationMs(this.getPhase(), this.durations),
      remainingMs: this.remainingMs(now),
      roundDurationMs: TAI_XIU_ROUND_MS,
      fair: {
        serverSeedHash: this.roll.serverSeedHash,
        outcomeHash: this.roll.outcomeHash
      }
    };
    if (this.facesPublic) {
      snapshot.dice = this.roll.dice;
      snapshot.sum = this.roll.sum;
      snapshot.bao = this.roll.bao;
      snapshot.result = this.roll.result;
    }
    if (this.seedPublic) snapshot.serverSeed = this.roll.serverSeed;
    return snapshot;
  }

  /** Advance every elapsed window. Catch-up uses the scheduled boundary, not wall clock. */
  tick(now = this.nowFn()): SessionTransition[] {
    const events: SessionTransition[] = [];
    for (;;) {
      const duration = phaseDurationMs(this.getPhase(), this.durations);
      if (now - this.phaseStartedAt < duration) break;
      this.phaseStartedAt += duration;
      events.push(this.advanceClocked());
      if (events.length > 16) {
        throw new Error("Tai Xiu clock catch-up exceeded the expected phase count");
      }
    }
    return events;
  }

  start(): void {
    if (this.timer) return;
    const arm = () => {
      const wait = this.remainingMs();
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.tick();
        if (this.timer === undefined) arm();
      }, wait);
    };
    arm();
  }

  stop(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  override lock(): SessionTransition {
    return this.markManual(super.lock());
  }

  override reveal(): SessionTransition {
    return this.markManual(super.reveal());
  }

  override payout(): SessionTransition {
    return this.markManual(super.payout());
  }

  override nextRound(): SessionTransition {
    return this.markManual(super.nextRound());
  }

  override transition(to: SessionPhase): SessionTransition {
    return this.markManual(super.transition(to));
  }

  override advance(): SessionTransition {
    return this.markManual(super.advance());
  }

  /**
   * JSON clients must only see the public snapshot. TypeScript `private` fields
   * compile to ordinary properties, so a raw instance would leak dice and seed.
   */
  toJSON(): TaiXiuSnapshot {
    return this.taiXiuSnapshot();
  }

  protected override onPhaseEntered(phase: SessionPhase, previous: SessionPhase): void {
    void previous;
    if (phase === "REVEALING") {
      this.facesPublic = true;
      this.seedPublic = true;
    }
    if (phase === "BETTING") {
      this.roll = commitTaiXiuRoll(this.entropy);
      this.facesPublic = false;
      this.seedPublic = false;
    }
  }

  private advanceClocked(): SessionTransition {
    // Bypass the manual override. That override resets phaseStartedAt to the late
    // clock, which would stop catch-up after one non-zero window.
    return super.transition(legalNextPhase(this.getPhase()));
  }

  private markManual(event: SessionTransition): SessionTransition {
    this.phaseStartedAt = this.nowFn();
    return event;
  }
}

export function createTaiXiuSessionFsm(options: TaiXiuSessionOptions): TaiXiuSessionFsm {
  return new TaiXiuSessionFsm(options);
}
