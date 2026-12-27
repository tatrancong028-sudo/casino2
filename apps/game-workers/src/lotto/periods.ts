import { randomUUID } from "node:crypto";
import { LottoResultBook, type LottoResultStore } from "@casino/shared";
import {
  isBeforeCutoff,
  windowsToEnsure,
  type LottoProduct,
  type PeriodWindow
} from "./schedule.js";
import { drawDueFastPeriods } from "./draw.js";

export type LottoPeriodStatus = "OPEN" | "CUTOFF" | "RESULTED" | "SETTLING" | "SETTLED" | "VOID";

export type LottoPeriod = PeriodWindow & {
  id: string;
  status: LottoPeriodStatus;
};

export type LottoTicket = {
  id: string;
  periodId: string;
  userId: string;
  status: "accepted" | "cancelled";
  createdAt: Date;
  cancelledAt?: Date;
};

export class CutoffError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "CutoffError";
  }
}

export class LottoPeriodBook {
  readonly #periods = new Map<string, LottoPeriod>();
  readonly #tickets = new Map<string, LottoTicket>();

  #key(product: LottoProduct, periodKey: string): string {
    return `${product}:${periodKey}`;
  }

  getPeriod(product: LottoProduct, periodKey: string): LottoPeriod | undefined {
    return this.#periods.get(this.#key(product, periodKey));
  }

  getPeriodById(id: string): LottoPeriod | undefined {
    return [...this.#periods.values()].find((period) => period.id === id);
  }

  listPeriods(): LottoPeriod[] {
    return [...this.#periods.values()];
  }

  upsertOpen(window: PeriodWindow, now: Date): LottoPeriod {
    const key = this.#key(window.product, window.periodKey);
    const existing = this.#periods.get(key);
    if (existing) {
      return existing;
    }
    if (now.getTime() < window.opensAt.getTime()) {
      throw new Error("period is not due to open yet");
    }
    const status: LottoPeriodStatus = isBeforeCutoff(now, window.cutoffAt) ? "OPEN" : "CUTOFF";
    const period: LottoPeriod = {
      ...window,
      id: randomUUID(),
      status
    };
    this.#periods.set(key, period);
    return period;
  }

  markResulted(periodId: string): LottoPeriod {
    const period = this.getPeriodById(periodId);
    if (!period) {
      throw new CutoffError("period not found");
    }
    if (period.status === "RESULTED") {
      return period;
    }
    if (period.status !== "CUTOFF") {
      throw new CutoffError("period must be CUTOFF before results");
    }
    period.status = "RESULTED";
    return period;
  }

  applyCutoff(now: Date): LottoPeriod[] {
    const changed: LottoPeriod[] = [];
    for (const period of this.#periods.values()) {
      if (period.status === "OPEN" && !isBeforeCutoff(now, period.cutoffAt)) {
        period.status = "CUTOFF";
        changed.push(period);
      }
    }
    return changed;
  }

  /**
   * Cron tick: mở kỳ đến hạn, rồi đóng sổ mọi kỳ đã tới cut-off.
   */
  tick(now: Date): { opened: LottoPeriod[]; cutoff: LottoPeriod[] } {
    const opened: LottoPeriod[] = [];
    for (const window of windowsToEnsure(now)) {
      if (now.getTime() < window.opensAt.getTime()) {
        continue;
      }
      const before = this.getPeriod(window.product, window.periodKey);
      const period = this.upsertOpen(window, now);
      if (!before) opened.push(period);
    }
    const cutoff = this.applyCutoff(now);
    return { opened, cutoff };
  }

  openPeriodForBets(product: LottoProduct, now: Date): LottoPeriod | undefined {
    return this.listPeriods().find(
      (period) =>
        period.product === product &&
        period.status === "OPEN" &&
        isBeforeCutoff(now, period.cutoffAt)
    );
  }

  acceptTicket(periodId: string, userId: string, now: Date): LottoTicket {
    const period = this.getPeriodById(periodId);
    if (!period) {
      throw new CutoffError("period not found");
    }
    if (period.status !== "OPEN" || !isBeforeCutoff(now, period.cutoffAt)) {
      throw new CutoffError("period is closed for new tickets");
    }
    const ticket: LottoTicket = {
      id: randomUUID(),
      periodId,
      userId,
      status: "accepted",
      createdAt: now
    };
    this.#tickets.set(ticket.id, ticket);
    return ticket;
  }

  cancelTicket(ticketId: string, userId: string, now: Date): LottoTicket {
    const ticket = this.#tickets.get(ticketId);
    if (!ticket || ticket.userId !== userId) {
      throw new CutoffError("ticket not found");
    }
    if (ticket.status === "cancelled") {
      throw new CutoffError("ticket already cancelled");
    }
    const period = this.getPeriodById(ticket.periodId);
    if (!period) {
      throw new CutoffError("period not found");
    }
    if (period.status !== "OPEN" || !isBeforeCutoff(now, period.cutoffAt)) {
      throw new CutoffError("cancel rejected after cut-off");
    }
    ticket.status = "cancelled";
    ticket.cancelledAt = now;
    return ticket;
  }
}

export type CronHandle = {
  stop: () => void;
};

/** Cronjob: mỗi giây mở kỳ mới, đóng sổ, rồi sinh kết quả quay nhanh đã tới giờ quay. */
export function startLottoCron(
  book: LottoPeriodBook,
  intervalMs = 1000,
  now: () => Date = () => new Date(),
  results: LottoResultStore = new LottoResultBook()
): CronHandle {
  let running = false;
  const run = async (at: Date): Promise<void> => {
    if (running) return;
    running = true;
    try {
      book.tick(at);
      await drawDueFastPeriods(book, results, at);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => {
    void run(now());
  }, intervalMs);
  void run(now());
  return {
    stop: () => clearInterval(timer)
  };
}
