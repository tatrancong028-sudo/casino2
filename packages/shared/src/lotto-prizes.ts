import { csprngInt } from "./csprng.js";

/** Kỳ Lô Đề. Quay nhanh dùng cấu trúc Miền Bắc. */
export const LOTTO_PRODUCTS = ["SOUTH", "CENTRAL", "NORTH", "FAST_1M", "FAST_5M"] as const;
export type LottoProduct = (typeof LOTTO_PRODUCTS)[number];

export const PRIZE_STRUCTURES = ["NORTH_27", "SOUTH_18"] as const;
export type PrizeStructure = (typeof PRIZE_STRUCTURES)[number];

export type DigitSource = () => number;

export type NorthPrizeBoard = {
  structure: "NORTH_27";
  special: string;
  first: string;
  second: string[];
  third: string[];
  fourth: string[];
  fifth: string[];
  sixth: string[];
  seventh: string[];
};

export type SouthPrizeBoard = {
  structure: "SOUTH_18";
  eighth: string;
  seventh: string;
  sixth: string[];
  fifth: string;
  fourth: string[];
  third: string[];
  second: string;
  first: string;
  special: string;
};

export type PrizeBoard = NorthPrizeBoard | SouthPrizeBoard;

type PrizeSlot = {
  key: string;
  digits: number;
  count: number;
};

/** Miền Bắc và quay nhanh: 27 giải. */
export const NORTH_27_SLOTS: readonly PrizeSlot[] = [
  { key: "special", digits: 5, count: 1 },
  { key: "first", digits: 5, count: 1 },
  { key: "second", digits: 5, count: 2 },
  { key: "third", digits: 5, count: 6 },
  { key: "fourth", digits: 4, count: 4 },
  { key: "fifth", digits: 4, count: 6 },
  { key: "sixth", digits: 3, count: 3 },
  { key: "seventh", digits: 2, count: 4 }
];

/** Miền Nam / Miền Trung: 18 giải. */
export const SOUTH_18_SLOTS: readonly PrizeSlot[] = [
  { key: "eighth", digits: 2, count: 1 },
  { key: "seventh", digits: 3, count: 1 },
  { key: "sixth", digits: 4, count: 3 },
  { key: "fifth", digits: 4, count: 1 },
  { key: "fourth", digits: 5, count: 7 },
  { key: "third", digits: 5, count: 2 },
  { key: "second", digits: 5, count: 1 },
  { key: "first", digits: 5, count: 1 },
  { key: "special", digits: 6, count: 1 }
];

export function isLottoProduct(value: string): value is LottoProduct {
  return (LOTTO_PRODUCTS as readonly string[]).includes(value);
}

export function isFastProduct(product: LottoProduct): boolean {
  return product === "FAST_1M" || product === "FAST_5M";
}

export function prizeStructureFor(product: LottoProduct): PrizeStructure {
  return product === "SOUTH" || product === "CENTRAL" ? "SOUTH_18" : "NORTH_27";
}

export function slotsFor(structure: PrizeStructure): readonly PrizeSlot[] {
  return structure === "NORTH_27" ? NORTH_27_SLOTS : SOUTH_18_SLOTS;
}

export function prizeCount(board: PrizeBoard): number {
  return flattenPrizes(board).length;
}

export function flattenPrizes(board: PrizeBoard): string[] {
  const slots = slotsFor(board.structure);
  const values: string[] = [];
  for (const slot of slots) {
    const raw = (board as Record<string, unknown>)[slot.key];
    if (slot.count === 1) {
      values.push(String(raw));
    } else if (Array.isArray(raw)) {
      for (const item of raw) values.push(String(item));
    }
  }
  return values;
}

function httpError(message: string, statusCode: number): Error & { statusCode: number } {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
}

/** Mỗi chữ số lấy từ CSPRNG. Không dùng Math.random. */
export function csprngDigit(): number {
  return csprngInt(0, 10);
}

function drawNumber(digits: number, nextDigit: DigitSource): string {
  let value = "";
  for (let i = 0; i < digits; i += 1) {
    const digit = nextDigit();
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) {
      throw new Error("digit source must return an integer 0-9");
    }
    value += String(digit);
  }
  return value;
}

function drawSlot(slot: PrizeSlot, nextDigit: DigitSource): string | string[] {
  if (slot.count === 1) {
    return drawNumber(slot.digits, nextDigit);
  }
  const values: string[] = [];
  for (let i = 0; i < slot.count; i += 1) {
    values.push(drawNumber(slot.digits, nextDigit));
  }
  return values;
}

export function generatePrizeBoard(
  structure: PrizeStructure,
  nextDigit: DigitSource = csprngDigit
): PrizeBoard {
  const board: Record<string, unknown> = { structure };
  for (const slot of slotsFor(structure)) {
    board[slot.key] = drawSlot(slot, nextDigit);
  }
  return parsePrizeBoard(structure, board);
}

/** Kỳ quay nhanh luôn sinh bảng 27 giải Miền Bắc bằng CSPRNG. */
export function generateFastDrawBoard(nextDigit: DigitSource = csprngDigit): NorthPrizeBoard {
  const board = generatePrizeBoard("NORTH_27", nextDigit);
  if (board.structure !== "NORTH_27") {
    throw new Error("fast draw must use NORTH_27");
  }
  return board;
}

function readPrizeValue(raw: unknown, digits: number, label: string): string {
  if (typeof raw !== "string") {
    throw httpError(`${label} must be a string of ${digits} digits`, 400);
  }
  if (!new RegExp(`^[0-9]{${digits}}$`).test(raw)) {
    throw httpError(`${label} must be exactly ${digits} digits`, 400);
  }
  return raw;
}

export function parsePrizeBoard(structure: PrizeStructure, raw: unknown): PrizeBoard {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw httpError("prize board must be an object", 400);
  }
  const input = raw as Record<string, unknown>;
  if (input.structure !== undefined && input.structure !== structure) {
    throw httpError(`prize board structure must be ${structure}`, 400);
  }

  const slots = slotsFor(structure);
  const allowed = new Set<string>(["structure", ...slots.map((slot) => slot.key)]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw httpError(`unexpected prize field ${key}`, 400);
    }
  }

  const board: Record<string, unknown> = { structure };
  for (const slot of slots) {
    const value = input[slot.key];
    if (slot.count === 1) {
      board[slot.key] = readPrizeValue(value, slot.digits, slot.key);
      continue;
    }
    if (!Array.isArray(value) || value.length !== slot.count) {
      throw httpError(`${slot.key} must contain exactly ${slot.count} prizes`, 400);
    }
    board[slot.key] = value.map((item, index) =>
      readPrizeValue(item, slot.digits, `${slot.key}[${index}]`)
    );
  }

  const parsed = board as PrizeBoard;
  const expected = structure === "NORTH_27" ? 27 : 18;
  if (prizeCount(parsed) !== expected) {
    throw httpError(`prize board must contain ${expected} prizes`, 400);
  }
  return parsed;
}

export function defaultStation(product: LottoProduct): string | undefined {
  if (product === "NORTH") return "MB";
  if (isFastProduct(product)) return "FAST";
  return undefined;
}

export function normalizeStation(product: LottoProduct, station: string | undefined): string {
  const fallback = defaultStation(product);
  const value = (station ?? fallback ?? "").trim().toUpperCase();
  if (!value) {
    throw httpError("station is required for SOUTH and CENTRAL boards", 400);
  }
  if (!/^[A-Z0-9_-]{2,16}$/.test(value)) {
    throw httpError("station must be 2-16 chars A-Z, 0-9, _ or -", 400);
  }
  if (product === "NORTH" && value !== "MB") {
    throw httpError("NORTH station must be MB", 400);
  }
  if (isFastProduct(product) && value !== "FAST") {
    throw httpError("fast draw station must be FAST", 400);
  }
  return value;
}
