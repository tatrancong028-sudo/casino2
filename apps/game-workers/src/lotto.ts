export const workerName = "lotto";
export const games = ["lo-de"] as const;

export {
  LottoPeriodBook,
  CutoffError,
  startLottoCron,
  type CronHandle,
  type LottoPeriod,
  type LottoTicket
} from "./lotto/periods.js";

export {
  LOTTO_PRODUCTS,
  isBeforeCutoff,
  regionPeriodForDay,
  fast1mPeriod,
  fast5mPeriod,
  windowsToEnsure,
  type LottoProduct,
  type PeriodWindow
} from "./lotto/schedule.js";

export { LOTTO_TZ, ictDate, ictParts } from "./lotto/timezone.js";

export {
  DrawError,
  applyApprovedRegionResults,
  drawDueFastPeriods
} from "./lotto/draw.js";
