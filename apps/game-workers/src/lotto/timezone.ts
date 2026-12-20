export const LOTTO_TZ = "Asia/Ho_Chi_Minh";
/** Việt Nam dùng UTC+7 quanh năm, không đổi giờ mùa hè. */
export const ICT_OFFSET_HOURS = 7;

export type IctParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

export function ictParts(date: Date): IctParts {
  const shifted = new Date(date.getTime() + ICT_OFFSET_HOURS * 60 * 60 * 1000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    millisecond: shifted.getUTCMilliseconds()
  };
}

export function ictDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond = 0
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, hour - ICT_OFFSET_HOURS, minute, second, millisecond)
  );
}

export function ictYmd(parts: Pick<IctParts, "year" | "month" | "day">): string {
  const mm = String(parts.month).padStart(2, "0");
  const dd = String(parts.day).padStart(2, "0");
  return `${parts.year}-${mm}-${dd}`;
}

export function addIctDays(parts: IctParts, days: number): IctParts {
  const utc = ictDate(parts.year, parts.month, parts.day, 12, 0, 0);
  utc.setUTCDate(utc.getUTCDate() + days);
  return ictParts(utc);
}
