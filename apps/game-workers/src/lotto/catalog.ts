import type { LottoProduct } from "./schedule.js";
import { LottoTicketError } from "./errors.js";

export const LOTTO_BET_TYPES = [
  "BAO_LO_2",
  "BAO_LO_3",
  "DE_DAU",
  "DE_DUOI",
  "BA_CANG",
  "XIEN_2",
  "XIEN_3",
  "XIEN_4",
  "LO_TRUOT_4"
] as const;

export type LottoBetType = (typeof LOTTO_BET_TYPES)[number];

export type ParsedLine = {
  betType: LottoBetType;
  numbers: string[];
  points: number;
  unitPrice: bigint;
  stakeAmount: bigint;
  stakes: Array<{ numberKey: string; points: number }>;
};

export type ParsedTicket = {
  lines: ParsedLine[];
  stakeAmount: bigint;
};

const TWO_DIGIT = new Set(["BAO_LO_2", "DE_DAU", "DE_DUOI", "XIEN_2", "XIEN_3", "XIEN_4", "LO_TRUOT_4"]);
const THREE_DIGIT = new Set(["BAO_LO_3", "BA_CANG"]);
const COMBO_SIZE: Partial<Record<LottoBetType, number>> = {
  XIEN_2: 2,
  XIEN_3: 3,
  XIEN_4: 4,
  LO_TRUOT_4: 4
};

export const USER_NUMBER_CAP: Record<LottoBetType, number> = {
  BAO_LO_2: 100,
  BAO_LO_3: 50,
  DE_DAU: 200,
  DE_DUOI: 200,
  BA_CANG: 50,
  XIEN_2: 100,
  XIEN_3: 100,
  XIEN_4: 100,
  LO_TRUOT_4: 100
};

export const USER_PERIOD_CAP: Record<LottoBetType, number> = {
  BAO_LO_2: 500,
  BAO_LO_3: 200,
  DE_DAU: 400,
  DE_DUOI: 400,
  BA_CANG: 100,
  XIEN_2: 200,
  XIEN_3: 200,
  XIEN_4: 200,
  LO_TRUOT_4: 200
};

export const GLOBAL_NUMBER_CAP: Record<LottoBetType, number> = {
  BAO_LO_2: 5000,
  BAO_LO_3: 1000,
  DE_DAU: 10000,
  DE_DUOI: 10000,
  BA_CANG: 1000,
  XIEN_2: 2000,
  XIEN_3: 2000,
  XIEN_4: 2000,
  LO_TRUOT_4: 2000
};

export function isLottoBetType(value: string): value is LottoBetType {
  return (LOTTO_BET_TYPES as readonly string[]).includes(value);
}

export function isNorthStructure(product: LottoProduct): boolean {
  return product === "NORTH" || product === "FAST_1M" || product === "FAST_5M";
}

export function unitPrice(product: LottoProduct, betType: LottoBetType): bigint {
  if (betType === "BAO_LO_2" || betType === "BAO_LO_3") {
    return isNorthStructure(product) ? 2300n : 1800n;
  }
  return 100n;
}

export function defaultStation(product: LottoProduct): string | undefined {
  if (product === "NORTH") return "MB";
  if (product === "FAST_1M" || product === "FAST_5M") return "FAST";
  return undefined;
}

export function resolveStation(product: LottoProduct, raw: unknown): string {
  const fallback = defaultStation(product);
  const value = raw === undefined || raw === null || raw === "" ? fallback : String(raw).trim().toUpperCase();
  if (!value) {
    throw new LottoTicketError("STATION_REQUIRED", "South and Central tickets require a station");
  }
  if (!/^[A-Z0-9_]{2,16}$/.test(value)) {
    throw new LottoTicketError("STATION_INVALID", "Station code is invalid");
  }
  if (fallback && value !== fallback) {
    throw new LottoTicketError("STATION_INVALID", `Station for ${product} must be ${fallback}`);
  }
  return value;
}

function parsePoints(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) return value;
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) return Number(value);
  throw new LottoTicketError("POINTS_INVALID", "Points must be an integer >= 1");
}

function parseNumber(betType: LottoBetType, value: unknown): string {
  if (typeof value !== "string") {
    throw new LottoTicketError("NUMBER_FORMAT", "Each number must be a string with leading zeros");
  }
  if (TWO_DIGIT.has(betType) && !/^[0-9]{2}$/.test(value)) {
    throw new LottoTicketError("NUMBER_FORMAT", "Lô 2, Đề, Xiên, and Lô trượt numbers must be 00-99");
  }
  if (THREE_DIGIT.has(betType) && !/^[0-9]{3}$/.test(value)) {
    throw new LottoTicketError("NUMBER_FORMAT", "Lô 3 and 3 càng numbers must be 000-999");
  }
  return value;
}

function uniqueSorted(numbers: string[]): string[] {
  return [...numbers].sort();
}

export function parseTicketLines(product: LottoProduct, rawLines: unknown): ParsedTicket {
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    throw new LottoTicketError("LINES_REQUIRED", "A ticket needs at least one bet line");
  }
  if (rawLines.length > 50) {
    throw new LottoTicketError("LINES_LIMIT", "A ticket can have at most 50 lines");
  }

  const lines: ParsedLine[] = [];
  let stakeAmount = 0n;

  for (const raw of rawLines) {
    if (!raw || typeof raw !== "object") {
      throw new LottoTicketError("LINE_INVALID", "Each line must be an object");
    }
    const row = raw as Record<string, unknown>;
    const betTypeRaw = String(row.betType ?? row.type ?? "");
    if (!isLottoBetType(betTypeRaw)) {
      throw new LottoTicketError("BET_TYPE_INVALID", `Unknown bet type ${betTypeRaw}`);
    }
    const betType = betTypeRaw;
    const points = parsePoints(row.points);
    if (!Array.isArray(row.numbers) || row.numbers.length === 0) {
      throw new LottoTicketError("NUMBERS_REQUIRED", "Each line needs numbers");
    }
    const numbers = row.numbers.map((item) => parseNumber(betType, item));
    const comboSize = COMBO_SIZE[betType];
    if (comboSize !== undefined) {
      if (numbers.length !== comboSize) {
        throw new LottoTicketError("COMBO_SIZE", `${betType} needs exactly ${comboSize} numbers`);
      }
      if (new Set(numbers).size !== numbers.length) {
        throw new LottoTicketError("COMBO_DUPLICATE", `${betType} numbers must be distinct`);
      }
    } else if (new Set(numbers).size !== numbers.length) {
      throw new LottoTicketError("NUMBER_DUPLICATE", "A line cannot repeat the same number");
    }

    const price = unitPrice(product, betType);
    const stakeCount = comboSize === undefined ? numbers.length : 1;
    const lineStake = price * BigInt(points) * BigInt(stakeCount);
    const stakes =
      comboSize === undefined
        ? numbers.map((number) => ({ numberKey: number, points }))
        : [{ numberKey: uniqueSorted(numbers).join("-"), points }];

    lines.push({
      betType,
      numbers: comboSize === undefined ? numbers : uniqueSorted(numbers),
      points,
      unitPrice: price,
      stakeAmount: lineStake,
      stakes
    });
    stakeAmount += lineStake;
  }

  return { lines, stakeAmount };
}
