import {
  AbstractSessionFsm,
  SessionFsmError,
  type SessionPhase,
  type SessionTransition
} from "../session-fsm.js";
import {
  XocDiaFairRound,
  classifyCoins,
  csprngHex,
  type XocDiaCoins,
  type XocDiaFairReveal,
  type XocDiaOutcome
} from "./coins.js";

/** Xóc Đĩa public lifecycle from XD-T01 / XD-T03. */
export const XOC_DIA_PHASES = ["SHAKING", "BETTING", "LOCKING", "OPENING"] as const;
export type XocDiaPhase = (typeof XOC_DIA_PHASES)[number];

const LEGAL_NEXT_XD: Record<XocDiaPhase, XocDiaPhase> = {
  SHAKING: "BETTING",
  BETTING: "LOCKING",
  LOCKING: "OPENING",
  OPENING: "SHAKING"
};

/** P0 durations from docs/games/xoc-dia.md. Total 45_000 ms. */
export const XOC_DIA_PHASE_MS = {
  SHAKING: 2_000,
  BETTING: 30_000,
  LOCKING: 3_000,
  OPENING: 10_000
} as const;

export const XOC_DIA_SESSION_MS = 45_000;

/**
 * Map the Xóc Đĩa public phase onto the shared house FSM (CORE-T27).
 * SHAKING sits on house BETTING before bets open. OPENING covers house REVEALING and PAYOUT.
 */
export const XOC_DIA_HOUSE_PHASE: Record<XocDiaPhase, SessionPhase> = {
  SHAKING: "BETTING",
  BETTING: "BETTING",
  LOCKING: "LOCKING",
  OPENING: "PAYOUT"
};

export type XocDiaFsmErrorCode =
  | "ILLEGAL_XOC_DIA_TRANSITION"
  | "INVALID_XOC_DIA_CONFIG"
  | "RESULT_NOT_COMMITTED"
  | "RESULT_HIDDEN";

export class XocDiaFsmError extends Error {
  readonly code: XocDiaFsmErrorCode;
  readonly from?: XocDiaPhase;
  readonly to?: XocDiaPhase;

  constructor(
    code: XocDiaFsmErrorCode,
    message: string,
    extra: { from?: XocDiaPhase; to?: XocDiaPhase } = {}
  ) {
    super(message);
    this.name = "XocDiaFsmError";
    this.code = code;
    this.from = extra.from;
    this.to = extra.to;
  }
}

export type XocDiaFsmOptions = {
  tableId: string;
  sessionId?: string;
  clientSeed?: string;
  serverSeed?: string;
};

export type XocDiaPublicResult = {
  coins: XocDiaCoins;
  outcome: XocDiaOutcome;
  fair: XocDiaFairReveal;
};

export type XocDiaSnapshot = {
  game: "xoc-dia";
  sessionId: string;
  tableId: string;
  phase: XocDiaPhase;
  housePhase: SessionPhase;
  round: number;
  acceptsBets: boolean;
  durationMs: number;
  serverSeedHash: string;
  coins: XocDiaCoins | null;
  outcome: XocDiaOutcome | null;
};

export type XocDiaTransition = XocDiaSnapshot & {
  previousPhase: XocDiaPhase;
};

export function isXocDiaPhase(value: string): value is XocDiaPhase {
  return (XOC_DIA_PHASES as readonly string[]).includes(value);
}

export function legalNextXocDiaPhase(phase: XocDiaPhase): XocDiaPhase {
  return LEGAL_NEXT_XD[phase];
}

export function isLegalXocDiaTransition(from: XocDiaPhase, to: XocDiaPhase): boolean {
  return LEGAL_NEXT_XD[from] === to;
}

export function xocDiaPhaseAtElapsed(elapsedMs: number): XocDiaPhase {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new XocDiaFsmError("INVALID_XOC_DIA_CONFIG", "elapsedMs must be >= 0");
  }
  const t = elapsedMs % XOC_DIA_SESSION_MS;
  if (t < XOC_DIA_PHASE_MS.SHAKING) return "SHAKING";
  if (t < XOC_DIA_PHASE_MS.SHAKING + XOC_DIA_PHASE_MS.BETTING) return "BETTING";
  if (t < XOC_DIA_PHASE_MS.SHAKING + XOC_DIA_PHASE_MS.BETTING + XOC_DIA_PHASE_MS.LOCKING) {
    return "LOCKING";
  }
  return "OPENING";
}

function requireDurations(): void {
  const total =
    XOC_DIA_PHASE_MS.SHAKING +
    XOC_DIA_PHASE_MS.BETTING +
    XOC_DIA_PHASE_MS.LOCKING +
    XOC_DIA_PHASE_MS.OPENING;
  if (total !== XOC_DIA_SESSION_MS) {
    throw new XocDiaFsmError(
      "INVALID_XOC_DIA_CONFIG",
      `Xóc Đĩa phase durations must sum to ${XOC_DIA_SESSION_MS} ms`
    );
  }
}

/**
 * Xóc Đĩa session FSM. Inherits the shared house machine and maps
 * SHAKING -> BETTING -> LOCKING -> OPENING onto it.
 *
 * Coins are drawn and the SHA-256 server-seed hash is published in SHAKING.
 * Faces stay hidden until OPENING. Settlement stays in XD-T05.
 */
export class XocDiaSessionFsm extends AbstractSessionFsm {
  private xdPhase: XocDiaPhase = "SHAKING";
  private readonly configuredClientSeed?: string;
  private readonly configuredServerSeed?: string;
  private firstCommit = true;
  private fair: XocDiaFairRound;
  private committedCoins: XocDiaCoins;
  private clientSeed: string;

  constructor(options: XocDiaFsmOptions) {
    super({ game: "xoc-dia", tableId: options.tableId, sessionId: options.sessionId });
    requireDurations();
    this.configuredClientSeed = options.clientSeed;
    this.configuredServerSeed = options.serverSeed;
    this.clientSeed = "";
    this.fair = this.commitRound();
    this.committedCoins = this.fair.hiddenCoins();
  }

  getGamePhase(): XocDiaPhase {
    return this.xdPhase;
  }

  getHousePhase(): SessionPhase {
    return this.getPhase();
  }

  override canAcceptBets(): boolean {
    return this.xdPhase === "BETTING";
  }

  canTransitionGame(to: XocDiaPhase): boolean {
    return isLegalXocDiaTransition(this.xdPhase, to);
  }

  serverSeedHash(): string {
    return this.fair.serverSeedHash;
  }

  /** Coins are generated in SHAKING and stay hidden until OPENING. */
  visibleCoins(): XocDiaCoins | null {
    return this.xdPhase === "OPENING" ? this.committedCoins : null;
  }

  visibleOutcome(): XocDiaOutcome | null {
    const coins = this.visibleCoins();
    return coins ? classifyCoins(coins) : null;
  }

  revealedFair(): XocDiaPublicResult {
    if (this.xdPhase !== "OPENING") {
      throw new XocDiaFsmError("RESULT_HIDDEN", "coins and server seed stay hidden until OPENING");
    }
    const fair = this.fair.reveal();
    return {
      coins: fair.coins,
      outcome: classifyCoins(fair.coins),
      fair
    };
  }

  gameSnapshot(): XocDiaSnapshot {
    return {
      game: "xoc-dia",
      sessionId: this.sessionId,
      tableId: this.tableId,
      phase: this.xdPhase,
      housePhase: this.getPhase(),
      round: this.getRound(),
      acceptsBets: this.canAcceptBets(),
      durationMs: XOC_DIA_PHASE_MS[this.xdPhase],
      serverSeedHash: this.fair.serverSeedHash,
      coins: this.visibleCoins(),
      outcome: this.visibleOutcome()
    };
  }

  /** JSON serialization is the public snapshot only. Hidden coins and the server seed stay off the wire. */
  toJSON(): XocDiaSnapshot {
    return this.gameSnapshot();
  }

  startBetting(): XocDiaTransition {
    return this.transitionGame("BETTING");
  }

  open(): XocDiaTransition {
    return this.transitionGame("OPENING");
  }

  shake(): XocDiaTransition {
    return this.transitionGame("SHAKING");
  }

  transitionGame(to: XocDiaPhase): XocDiaTransition {
    const from = this.xdPhase;
    if (!isLegalXocDiaTransition(from, to)) {
      throw new XocDiaFsmError(
        "ILLEGAL_XOC_DIA_TRANSITION",
        `Illegal Xóc Đĩa transition ${from} -> ${to}`,
        { from, to }
      );
    }
    this.applyHouseMove(from, to);
    this.xdPhase = to;
    if (to === "SHAKING") {
      this.fair = this.commitRound();
      this.committedCoins = this.fair.hiddenCoins();
    }
    if (to === "OPENING") {
      this.fair.reveal();
    }
    return {
      ...this.gameSnapshot(),
      previousPhase: from
    };
  }

  advanceGame(): XocDiaTransition {
    return this.transitionGame(legalNextXocDiaPhase(this.xdPhase));
  }

  override lock(): SessionTransition {
    const previousPhase = this.getPhase();
    this.transitionGame("LOCKING");
    return this.houseTransition(previousPhase);
  }

  override reveal(): SessionTransition {
    const previousPhase = this.getPhase();
    this.transitionGame("OPENING");
    return this.houseTransition(previousPhase);
  }

  override payout(): SessionTransition {
    if (this.xdPhase !== "OPENING" || this.getPhase() !== "PAYOUT") {
      throw new SessionFsmError(
        "ILLEGAL_SESSION_TRANSITION",
        `Illegal session transition ${this.getPhase()} -> PAYOUT`,
        { from: this.getPhase(), to: "PAYOUT" }
      );
    }
    return this.houseTransition("REVEALING");
  }

  override nextRound(): SessionTransition {
    const previousPhase = this.getPhase();
    this.transitionGame("SHAKING");
    return this.houseTransition(previousPhase);
  }

  override advance(): SessionTransition {
    const previousPhase = this.getPhase();
    this.advanceGame();
    return this.houseTransition(previousPhase);
  }

  override transition(to: SessionPhase): SessionTransition {
    if (to === "LOCKING") return this.lock();
    if (to === "REVEALING") {
      if (this.xdPhase !== "LOCKING") {
        throw new SessionFsmError(
          "ILLEGAL_SESSION_TRANSITION",
          `Illegal session transition ${this.getPhase()} -> REVEALING`,
          { from: this.getPhase(), to: "REVEALING" }
        );
      }
      const previousPhase = this.getPhase();
      super.transition("REVEALING");
      this.xdPhase = "OPENING";
      this.fair.reveal();
      return this.houseTransition(previousPhase);
    }
    if (to === "PAYOUT") {
      if (this.getPhase() === "REVEALING") {
        const previousPhase = this.getPhase();
        super.transition("PAYOUT");
        this.xdPhase = "OPENING";
        return this.houseTransition(previousPhase);
      }
      return this.payout();
    }
    if (to === "BETTING") return this.nextRound();
    throw new SessionFsmError(
      "ILLEGAL_SESSION_TRANSITION",
      `Illegal session transition ${this.getPhase()} -> ${to}`,
      { from: this.getPhase(), to }
    );
  }

  private commitRound(): XocDiaFairRound {
    this.clientSeed = this.configuredClientSeed?.trim() || csprngHex(16);
    const nonce = this.getRound();
    const serverSeed = this.firstCommit ? this.configuredServerSeed : undefined;
    this.firstCommit = false;
    return XocDiaFairRound.commit({
      serverSeed,
      clientSeed: this.clientSeed,
      nonce
    });
  }

  private applyHouseMove(from: XocDiaPhase, to: XocDiaPhase): void {
    if (from === "SHAKING" && to === "BETTING") {
      if (this.getPhase() !== "BETTING") {
        throw new SessionFsmError(
          "ILLEGAL_SESSION_TRANSITION",
          `House FSM must be BETTING when Xóc Đĩa leaves SHAKING`,
          { from: this.getPhase(), to: "BETTING" }
        );
      }
      return;
    }
    if (from === "BETTING" && to === "LOCKING") {
      super.transition("LOCKING");
      return;
    }
    if (from === "LOCKING" && to === "OPENING") {
      super.transition("REVEALING");
      super.transition("PAYOUT");
      return;
    }
    if (from === "OPENING" && to === "SHAKING") {
      if (this.getPhase() === "REVEALING") {
        super.transition("PAYOUT");
      }
      super.transition("BETTING");
      return;
    }
    throw new XocDiaFsmError(
      "ILLEGAL_XOC_DIA_TRANSITION",
      `Illegal Xóc Đĩa transition ${from} -> ${to}`,
      { from, to }
    );
  }

  private houseTransition(previousPhase: SessionPhase): SessionTransition {
    return {
      ...this.snapshot(),
      previousPhase
    };
  }
}

export function createXocDiaSessionFsm(options: XocDiaFsmOptions): XocDiaSessionFsm {
  return new XocDiaSessionFsm(options);
}
