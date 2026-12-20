import {
  isFastProduct,
  type LottoResultRecord,
  type LottoResultStore
} from "@casino/shared";
import type { LottoPeriodBook } from "./periods.js";

export class DrawError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "DrawError";
  }
}

/**
 * Sinh kết quả kỳ quay nhanh đã tới giờ quay.
 * Bảng 27 giải, CSPRNG, tự duyệt. Không sinh kết quả 3 miền.
 */
export async function drawDueFastPeriods(
  periods: LottoPeriodBook,
  results: LottoResultStore,
  now: Date
): Promise<LottoResultRecord[]> {
  const drawn: LottoResultRecord[] = [];
  for (const period of periods.listPeriods()) {
    if (!isFastProduct(period.product)) continue;
    if (period.status !== "CUTOFF" && period.status !== "RESULTED") continue;
    if (now.getTime() < period.drawAt.getTime()) continue;

    const existing = await results.get({
      product: period.product,
      periodKey: period.periodKey,
      station: "FAST"
    });
    if (existing) {
      if (period.status === "CUTOFF") {
        periods.markResulted(period.id);
      }
      continue;
    }
    if (period.status !== "CUTOFF") continue;
    if (period.product !== "FAST_1M" && period.product !== "FAST_5M") continue;

    const record = await results.recordFastDraw({
      product: period.product,
      periodKey: period.periodKey,
      now
    });
    periods.markResulted(period.id);
    drawn.push(record);
  }
  return drawn;
}

/** 3 miền chỉ RESULTED khi mọi đài đã nhập đều được duyệt và có ít nhất một bảng. */
export async function applyApprovedRegionResults(
  periods: LottoPeriodBook,
  results: LottoResultStore,
  periodId: string
): Promise<void> {
  const period = periods.getPeriodById(periodId);
  if (!period) {
    throw new DrawError("period not found");
  }
  if (isFastProduct(period.product)) {
    throw new DrawError("fast periods result from CSPRNG");
  }
  if (period.status !== "CUTOFF" && period.status !== "RESULTED") {
    throw new DrawError("region period is not ready for results");
  }
  const boards = await results.list({ product: period.product, periodKey: period.periodKey });
  if (boards.length === 0) {
    throw new DrawError("region result is missing");
  }
  if (boards.some((board) => board.approvalStatus !== "approved")) {
    throw new DrawError("region result is waiting for admin approval");
  }
  if (period.status === "CUTOFF") {
    periods.markResulted(period.id);
  }
}
