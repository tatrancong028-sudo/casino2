export const TAI_XIU_SIDES = ["TAI", "XIU"] as const;
export type TaiXiuBetSide = (typeof TAI_XIU_SIDES)[number];

export type TaiXiuBalanceBet = {
  betSeq: number;
  userId: string;
  side: TaiXiuBetSide;
  stake: number;
};

export type TaiXiuBalanceLine = TaiXiuBalanceBet & {
  kept: number;
  refund: number;
};

export type TaiXiuBalanceResult = {
  taiTotal: number;
  xiuTotal: number;
  matched: number;
  excess: number;
  heavySide: TaiXiuBetSide | null;
  lines: TaiXiuBalanceLine[];
};

export function isTaiXiuBetSide(value: string): value is TaiXiuBetSide {
  return (TAI_XIU_SIDES as readonly string[]).includes(value);
}

/**
 * TX-T01 cân cửa: match both doors, then refund the heavier side in FIFO
 * `bet_seq` order. A bet that crosses `matched` is kept in part.
 */
export function balanceTaiXiuBets(bets: readonly TaiXiuBalanceBet[]): TaiXiuBalanceResult {
  const ordered = [...bets].sort((a, b) => a.betSeq - b.betSeq);
  let taiTotal = 0;
  let xiuTotal = 0;
  for (const bet of ordered) {
    if (!Number.isInteger(bet.stake) || bet.stake <= 0) {
      throw new Error("Tai Xiu stake must be a positive integer xu amount");
    }
    if (bet.side === "TAI") taiTotal += bet.stake;
    else xiuTotal += bet.stake;
  }

  const matched = Math.min(taiTotal, xiuTotal);
  const excess = Math.abs(taiTotal - xiuTotal);
  const heavySide: TaiXiuBetSide | null =
    taiTotal === xiuTotal ? null : taiTotal > xiuTotal ? "TAI" : "XIU";

  let remainingKeep = matched;
  const lines = ordered.map((bet) => {
    if (!heavySide || bet.side !== heavySide) {
      return { ...bet, kept: bet.stake, refund: 0 };
    }
    const kept = Math.min(bet.stake, remainingKeep);
    remainingKeep -= kept;
    return { ...bet, kept, refund: bet.stake - kept };
  });

  return { taiTotal, xiuTotal, matched, excess, heavySide, lines };
}
