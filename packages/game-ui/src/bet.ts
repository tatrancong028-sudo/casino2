export type SpotBets = Record<string, number>;

export type BetBoardOptions = {
  balance: number;
  spots: readonly string[];
};

export type BetResult =
  | { ok: true; total: number; balance: number }
  | { ok: false; reason: "locked" | "unknown-spot" | "invalid-amount" | "insufficient" | "empty" };

function emptyBets(spots: readonly string[]): SpotBets {
  const bets: SpotBets = {};
  for (const spot of spots) bets[spot] = 0;
  return bets;
}

function sumBets(bets: SpotBets): number {
  return Object.values(bets).reduce((total, amount) => total + amount, 0);
}

export class BetBoard {
  readonly spots: readonly string[];
  private xu: number;
  private current: SpotBets;
  private previous: SpotBets;
  private locked = false;

  constructor(options: BetBoardOptions) {
    if (options.spots.length === 0) throw new Error("Bet board needs at least one spot");
    this.spots = [...options.spots];
    this.xu = Math.max(0, Math.trunc(options.balance));
    this.current = emptyBets(this.spots);
    this.previous = emptyBets(this.spots);
  }

  get balance(): number {
    return this.xu;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  get currentBets(): SpotBets {
    return { ...this.current };
  }

  get lastBets(): SpotBets {
    return { ...this.previous };
  }

  get currentTotal(): number {
    return sumBets(this.current);
  }

  get lastTotal(): number {
    return sumBets(this.previous);
  }

  setBalance(balance: number): void {
    this.xu = Math.max(0, Math.trunc(balance));
  }

  lock(): void {
    this.locked = true;
  }

  unlock(): void {
    this.locked = false;
  }

  place(spot: string, amount: number): BetResult {
    if (this.locked) return { ok: false, reason: "locked" };
    if (!this.spots.includes(spot)) return { ok: false, reason: "unknown-spot" };
    const xu = Math.trunc(amount);
    if (!Number.isFinite(xu) || xu <= 0) return { ok: false, reason: "invalid-amount" };
    if (this.currentTotal + xu > this.xu) return { ok: false, reason: "insufficient" };
    this.current[spot] = (this.current[spot] ?? 0) + xu;
    return { ok: true, total: this.currentTotal, balance: this.xu };
  }

  rebet(): BetResult {
    if (this.locked) return { ok: false, reason: "locked" };
    if (this.lastTotal <= 0) return { ok: false, reason: "empty" };
    if (this.lastTotal > this.xu) return { ok: false, reason: "insufficient" };
    this.current = { ...this.previous };
    return { ok: true, total: this.currentTotal, balance: this.xu };
  }

  double(): BetResult {
    if (this.locked) return { ok: false, reason: "locked" };
    if (this.currentTotal <= 0) return { ok: false, reason: "empty" };
    const doubled = this.currentTotal * 2;
    if (doubled > this.xu) return { ok: false, reason: "insufficient" };
    for (const spot of this.spots) {
      this.current[spot] = (this.current[spot] ?? 0) * 2;
    }
    return { ok: true, total: this.currentTotal, balance: this.xu };
  }

  clear(): BetResult {
    if (this.locked) return { ok: false, reason: "locked" };
    this.current = emptyBets(this.spots);
    return { ok: true, total: 0, balance: this.xu };
  }

  commit(): BetResult {
    if (this.currentTotal <= 0) return { ok: false, reason: "empty" };
    if (this.currentTotal > this.xu) return { ok: false, reason: "insufficient" };
    this.xu -= this.currentTotal;
    this.previous = { ...this.current };
    this.current = emptyBets(this.spots);
    this.locked = true;
    return { ok: true, total: this.lastTotal, balance: this.xu };
  }

  settle(payout: number): void {
    this.xu += Math.max(0, Math.trunc(payout));
    this.locked = false;
  }
}
