export const workerName = "lotto";
export const games = ["lo-de"] as const;

export { LottoTicketError } from "./lotto/errors.js";
export {
  LOTTO_BET_TYPES,
  parseTicketLines,
  resolveStation,
  unitPrice,
  type LottoBetType,
  type ParsedTicket
} from "./lotto/catalog.js";
export {
  ensureLottoPeriods,
  listOpenPeriods,
  loadTicket,
  type StoredPeriod,
  type StoredTicket
} from "./lotto/store.js";
export {
  cancelTicket,
  getTicket,
  placeTicket,
  type PlaceTicketInput,
  type TicketResult
} from "./lotto/tickets.js";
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
