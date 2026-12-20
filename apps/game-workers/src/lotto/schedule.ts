import { addIctDays, ictDate, ictParts, ictYmd, type IctParts } from "./timezone.js";

export const LOTTO_PRODUCTS = ["SOUTH", "CENTRAL", "NORTH", "FAST_1M", "FAST_5M"] as const;
export type LottoProduct = (typeof LOTTO_PRODUCTS)[number];

export type PeriodWindow = {
  product: LottoProduct;
  periodKey: string;
  opensAt: Date;
  cutoffAt: Date;
  drawAt: Date;
};

const REGION_CLOCK: Record<
  "SOUTH" | "CENTRAL" | "NORTH",
  { cutoffHour: number; cutoffMinute: number; drawHour: number; drawMinute: number }
> = {
  SOUTH: { cutoffHour: 16, cutoffMinute: 5, drawHour: 16, drawMinute: 15 },
  CENTRAL: { cutoffHour: 17, cutoffMinute: 5, drawHour: 17, drawMinute: 15 },
  NORTH: { cutoffHour: 18, cutoffMinute: 5, drawHour: 18, drawMinute: 15 }
};

function startOfIctDay(parts: IctParts): Date {
  return ictDate(parts.year, parts.month, parts.day, 0, 0, 0, 0);
}

export function regionPeriodForDay(
  product: "SOUTH" | "CENTRAL" | "NORTH",
  day: IctParts
): PeriodWindow {
  const clock = REGION_CLOCK[product];
  const periodKey = ictYmd(day);
  return {
    product,
    periodKey,
    opensAt: startOfIctDay(day),
    cutoffAt: ictDate(day.year, day.month, day.day, clock.cutoffHour, clock.cutoffMinute, 0, 0),
    drawAt: ictDate(day.year, day.month, day.day, clock.drawHour, clock.drawMinute, 0, 0)
  };
}

/** Kỳ FAST_1M quay lúc `drawAt` (giây 00). Cut-off giây 50 của phút trước giờ quay. */
export function fast1mPeriod(drawAt: Date): PeriodWindow {
  const parts = ictParts(drawAt);
  if (parts.second !== 0 || parts.millisecond !== 0) {
    throw new Error("FAST_1M drawAt must be on a minute boundary");
  }
  const cutoffAt = new Date(drawAt.getTime() - 10_000);
  const opensAt = new Date(cutoffAt.getTime() - 60_000);
  return {
    product: "FAST_1M",
    periodKey: drawAt.toISOString(),
    opensAt,
    cutoffAt,
    drawAt
  };
}

/** Kỳ FAST_5M quay lúc phút chia hết cho 5. Cut-off 20 giây trước giờ quay. */
export function fast5mPeriod(drawAt: Date): PeriodWindow {
  const parts = ictParts(drawAt);
  if (parts.minute % 5 !== 0 || parts.second !== 0 || parts.millisecond !== 0) {
    throw new Error("FAST_5M drawAt must be on a 5-minute boundary");
  }
  const cutoffAt = new Date(drawAt.getTime() - 20_000);
  const opensAt = new Date(cutoffAt.getTime() - 5 * 60_000);
  return {
    product: "FAST_5M",
    periodKey: drawAt.toISOString(),
    opensAt,
    cutoffAt,
    drawAt
  };
}

export function nextFast1mDraw(now: Date): Date {
  const parts = ictParts(now);
  const currentMinute = ictDate(parts.year, parts.month, parts.day, parts.hour, parts.minute, 0, 0);
  return new Date(currentMinute.getTime() + 60_000);
}

/**
 * Các cửa sổ kỳ cần tồn tại tại `now`.
 * Kỳ 3 miền: hôm nay, và ngày mai sau cut-off hôm nay.
 * Quay nhanh: kỳ đang nhận vé (nếu còn trước cut-off) và kỳ kế sau cut-off.
 */
export function windowsToEnsure(now: Date): PeriodWindow[] {
  const today = ictParts(now);
  const tomorrow = addIctDays(today, 1);
  const windows: PeriodWindow[] = [];

  for (const product of ["SOUTH", "CENTRAL", "NORTH"] as const) {
    const todayPeriod = regionPeriodForDay(product, today);
    windows.push(todayPeriod);
    if (now.getTime() >= todayPeriod.cutoffAt.getTime()) {
      windows.push(regionPeriodForDay(product, tomorrow));
    }
  }

  const fast1Draw = nextFast1mDraw(now);
  const fast1 = fast1mPeriod(fast1Draw);
  windows.push(fast1);
  if (now.getTime() >= fast1.cutoffAt.getTime()) {
    windows.push(fast1mPeriod(new Date(fast1Draw.getTime() + 60_000)));
  }

  const fast5Draw = upcomingFast5mDraw(now);
  const fast5 = fast5mPeriod(fast5Draw);
  windows.push(fast5);
  if (now.getTime() >= fast5.cutoffAt.getTime()) {
    windows.push(fast5mPeriod(new Date(fast5Draw.getTime() + 5 * 60_000)));
  }

  return windows;
}

/** Giờ quay FAST_5M kế tiếp theo đồng hồ, kể cả khi kỳ đó đã cut-off. */
export function upcomingFast5mDraw(now: Date): Date {
  const parts = ictParts(now);
  const minuteBlock = Math.floor(parts.minute / 5) * 5;
  const blockStart = ictDate(parts.year, parts.month, parts.day, parts.hour, minuteBlock, 0, 0);
  const draw = new Date(blockStart.getTime() + 5 * 60_000);
  if (now.getTime() < draw.getTime()) {
    return draw;
  }
  return new Date(draw.getTime() + 5 * 60_000);
}

/** Vé nhận khi timestamp server nhỏ hơn cut-off. Đúng cut-off thì từ chối. */
export function isBeforeCutoff(now: Date, cutoffAt: Date): boolean {
  return now.getTime() < cutoffAt.getTime();
}
