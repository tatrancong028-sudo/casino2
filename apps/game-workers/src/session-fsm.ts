import { randomUUID } from "node:crypto";

export const SESSION_PHASES = ["BETTING", "LOCKING", "REVEALING", "PAYOUT"] as const;
export type SessionPhase = (typeof SESSION_PHASES)[number];

/** House session games that share this lifecycle. Later game tasks inherit it. */
export const HOUSE_SESSION_GAMES = ["tai-xiu", "baccarat", "xoc-dia", "bau-cua"] as const;
export type HouseSessionGame = (typeof HOUSE_SESSION_GAMES)[number];

const LEGAL_NEXT: Record<SessionPhase, SessionPhase> = {
  BETTING: "LOCKING",
  LOCKING: "REVEALING",
  REVEALING: "PAYOUT",
  PAYOUT: "BETTING"
};

export type SessionFsmErrorCode =
  | "ILLEGAL_SESSION_TRANSITION"
  | "UNKNOWN_SESSION_GAME"
  | "INVALID_SESSION_ID";

export class SessionFsmError extends Error {
  readonly code: SessionFsmErrorCode;
  readonly from?: SessionPhase;
  readonly to?: SessionPhase;

  constructor(
    code: SessionFsmErrorCode,
    message: string,
    extra: { from?: SessionPhase; to?: SessionPhase } = {}
  ) {
    super(message);
    this.name = "SessionFsmError";
    this.code = code;
    this.from = extra.from;
    this.to = extra.to;
  }
}

export type SessionSnapshot = {
  game: HouseSessionGame;
  sessionId: string;
  tableId: string;
  phase: SessionPhase;
  round: number;
  acceptsBets: boolean;
};

export type SessionTransition = SessionSnapshot & {
  previousPhase: SessionPhase;
};

export type SessionFsmOptions = {
  game: HouseSessionGame;
  tableId: string;
  sessionId?: string;
  /** Restore a persisted house session. Skips the fresh BETTING round 1 start. */
  phase?: SessionPhase;
  round?: number;
};

export function isSessionPhase(value: string): value is SessionPhase {
  return (SESSION_PHASES as readonly string[]).includes(value);
}

export function isHouseSessionGame(value: string): value is HouseSessionGame {
  return (HOUSE_SESSION_GAMES as readonly string[]).includes(value);
}

export function legalNextPhase(phase: SessionPhase): SessionPhase {
  return LEGAL_NEXT[phase];
}

export function isLegalTransition(from: SessionPhase, to: SessionPhase): boolean {
  return LEGAL_NEXT[from] === to;
}

function requireId(value: string, field: string): string {
  const id = value.trim();
  if (!id) {
    throw new SessionFsmError("INVALID_SESSION_ID", `${field} is required`);
  }
  return id;
}

/**
 * Shared house-session lifecycle: BETTING -> LOCKING -> REVEALING -> PAYOUT.
 * After PAYOUT the machine returns to BETTING for the next round.
 * Game-specific durations, RNG, and settlement stay in later game tasks.
 */
export abstract class AbstractSessionFsm {
  readonly game: HouseSessionGame;
  readonly tableId: string;
  readonly sessionId: string;
  private phase: SessionPhase = "BETTING";
  private round = 1;

  protected constructor(options: SessionFsmOptions) {
    if (!isHouseSessionGame(options.game)) {
      throw new SessionFsmError(
        "UNKNOWN_SESSION_GAME",
        `Game ${String(options.game)} does not use the house session FSM`
      );
    }
    this.game = options.game;
    this.tableId = requireId(options.tableId, "tableId");
    this.sessionId = options.sessionId ? requireId(options.sessionId, "sessionId") : randomUUID();
    if (options.phase !== undefined) {
      if (!isSessionPhase(options.phase)) {
        throw new SessionFsmError(
          "ILLEGAL_SESSION_TRANSITION",
          `Cannot restore unknown session phase ${String(options.phase)}`
        );
      }
      this.phase = options.phase;
    }
    if (options.round !== undefined) {
      if (!Number.isInteger(options.round) || options.round < 1) {
        throw new SessionFsmError("INVALID_SESSION_ID", "round must be an integer >= 1");
      }
      this.round = options.round;
    }
  }

  getPhase(): SessionPhase {
    return this.phase;
  }

  getRound(): number {
    return this.round;
  }

  canAcceptBets(): boolean {
    return this.phase === "BETTING";
  }

  canTransition(to: SessionPhase): boolean {
    return isLegalTransition(this.phase, to);
  }

  snapshot(): SessionSnapshot {
    return {
      game: this.game,
      sessionId: this.sessionId,
      tableId: this.tableId,
      phase: this.phase,
      round: this.round,
      acceptsBets: this.canAcceptBets()
    };
  }

  transition(to: SessionPhase): SessionTransition {
    const from = this.phase;
    if (!isLegalTransition(from, to)) {
      throw new SessionFsmError(
        "ILLEGAL_SESSION_TRANSITION",
        `Illegal session transition ${from} -> ${to}`,
        { from, to }
      );
    }
    this.phase = to;
    if (to === "BETTING") this.round += 1;
    this.onPhaseEntered(to, from);
    return {
      ...this.snapshot(),
      previousPhase: from
    };
  }

  advance(): SessionTransition {
    return this.transition(legalNextPhase(this.phase));
  }

  lock(): SessionTransition {
    return this.transition("LOCKING");
  }

  reveal(): SessionTransition {
    return this.transition("REVEALING");
  }

  payout(): SessionTransition {
    return this.transition("PAYOUT");
  }

  nextRound(): SessionTransition {
    return this.transition("BETTING");
  }

  protected onPhaseEntered(phase: SessionPhase, previous: SessionPhase): void {
    void phase;
    void previous;
  }
}

export class HouseSessionFsm extends AbstractSessionFsm {
  constructor(options: SessionFsmOptions) {
    super(options);
  }
}

export function createHouseSessionFsm(options: SessionFsmOptions): HouseSessionFsm {
  return new HouseSessionFsm(options);
}

export function createHouseSessionFsms(tableId: string): Record<HouseSessionGame, HouseSessionFsm> {
  return {
    "tai-xiu": createHouseSessionFsm({ game: "tai-xiu", tableId: `${tableId}:tai-xiu` }),
    baccarat: createHouseSessionFsm({ game: "baccarat", tableId: `${tableId}:baccarat` }),
    "xoc-dia": createHouseSessionFsm({ game: "xoc-dia", tableId: `${tableId}:xoc-dia` }),
    "bau-cua": createHouseSessionFsm({ game: "bau-cua", tableId: `${tableId}:bau-cua` })
  };
}
