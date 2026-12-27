/**
 * SL-T03 Slot math engine.
 * Reel strips, paytable, and 25 paylines come from docs/games/slot.md (SL-T01).
 * Virtual coins only. Free Spins live in SL-T04. Jackpot and the spin API are out of scope.
 */
import { csprngInt } from "@casino/shared";

export const SLOT_SYMBOLS = [
  "TEN",
  "JACK",
  "QUEEN",
  "KING",
  "ACE",
  "COIN",
  "BELL",
  "BAR",
  "SEVEN",
  "WILD",
  "SCATTER",
  "BONUS"
] as const;

export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
export const STRIP_LENGTH = 32;
export const LINE_COUNT = 25;
export const MIN_TOTAL_BET = 50;
export const MAX_TOTAL_BET = 50_000;
export const STAKE_STEP = 50;

const SYMBOL_SET = new Set<string>(SLOT_SYMBOLS);

function parseStrip(text: string): SlotSymbol[] {
  const symbols = text.trim().split(/\s+/) as SlotSymbol[];
  if (symbols.length !== STRIP_LENGTH) {
    throw new Error(`reel strip must have ${STRIP_LENGTH} symbols, got ${symbols.length}`);
  }
  for (const symbol of symbols) {
    if (!SYMBOL_SET.has(symbol)) {
      throw new Error(`unknown slot symbol ${symbol}`);
    }
  }
  return symbols;
}

/** Five strips of 32 stops. Weights are the occurrence counts on these strips. */
export const REEL_STRIPS: readonly (readonly SlotSymbol[])[] = [
  parseStrip(
    "TEN JACK QUEEN KING ACE TEN COIN JACK BELL QUEEN TEN BAR KING ACE SCATTER TEN JACK SEVEN QUEEN BONUS KING COIN ACE TEN BELL JACK QUEEN BAR KING ACE COIN TEN"
  ),
  parseStrip(
    "JACK TEN WILD QUEEN KING ACE TEN BELL JACK COIN QUEEN SCATTER KING BAR ACE TEN SEVEN JACK BONUS QUEEN KING WILD ACE COIN TEN BELL JACK QUEEN BAR KING ACE TEN"
  ),
  parseStrip(
    "QUEEN TEN JACK WILD KING ACE COIN TEN BELL JACK SCATTER QUEEN KING BAR ACE TEN SEVEN JACK BONUS QUEEN WILD KING ACE COIN TEN BELL JACK QUEEN BAR KING ACE SEVEN"
  ),
  parseStrip(
    "KING TEN JACK QUEEN WILD ACE TEN COIN BELL JACK QUEEN SCATTER KING BAR ACE TEN SEVEN JACK BONUS QUEEN KING WILD ACE COIN TEN BELL JACK QUEEN BAR SEVEN ACE KING"
  ),
  parseStrip(
    "ACE TEN JACK QUEEN KING WILD TEN COIN BELL JACK QUEEN SCATTER KING BAR ACE TEN SEVEN JACK BONUS QUEEN KING ACE WILD COIN TEN BELL JACK QUEEN BAR SEVEN KING ACE"
  )
];

/** Row index per reel, reel 1 to reel 5. Row 0 is top. */
export const PAYLINES: readonly (readonly [number, number, number, number, number])[] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 0, 1, 0, 1],
  [1, 2, 1, 2, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 2, 0, 2, 0],
  [2, 0, 2, 0, 2],
  [0, 2, 2, 2, 0],
  [2, 0, 0, 0, 2],
  [0, 0, 2, 0, 0],
  [2, 2, 0, 2, 2],
  [0, 2, 1, 2, 0],
  [2, 0, 1, 0, 2]
];

type PayCounts = Partial<Record<3 | 4 | 5, number>>;

/** Multiples of line_bet. Scatter and Bonus do not pay on a line. */
export const PAYTABLE: Readonly<Record<Exclude<SlotSymbol, "SCATTER" | "BONUS">, PayCounts>> = {
  TEN: { 3: 11, 4: 30, 5: 80 },
  JACK: { 3: 10, 4: 30, 5: 100 },
  QUEEN: { 3: 15, 4: 40, 5: 120 },
  KING: { 3: 15, 4: 45, 5: 150 },
  ACE: { 3: 20, 4: 55, 5: 180 },
  COIN: { 3: 25, 4: 75, 5: 260 },
  BELL: { 3: 30, 4: 95, 5: 360 },
  BAR: { 3: 40, 4: 140, 5: 560 },
  SEVEN: { 3: 55, 4: 190, 5: 920 },
  WILD: { 5: 1500 }
};

/** matrix[row][reel]: 3 rows × 5 reels. Row 0 is the top of each window. */
export type SlotMatrix = SlotSymbol[][];

export type LineWin = {
  line: number;
  symbol: SlotSymbol;
  count: 3 | 4 | 5;
  multiplier: number;
  win: number;
  symbols: SlotSymbol[];
};

export type PaylineResult = {
  totalBet: number;
  lineBet: number;
  wins: LineWin[];
  totalWin: number;
};

export type SlotSpin = {
  stops: number[];
  matrix: SlotMatrix;
};

function assertStop(stop: number): void {
  if (!Number.isInteger(stop) || stop < 0 || stop >= STRIP_LENGTH) {
    throw new Error(`reel stop must be an integer in 0..${STRIP_LENGTH - 1}`);
  }
}

function assertSymbol(value: string): asserts value is SlotSymbol {
  if (!SYMBOL_SET.has(value)) {
    throw new Error(`unknown slot symbol ${value}`);
  }
}

function assertMatrix(matrix: SlotMatrix): void {
  if (matrix.length !== ROW_COUNT) {
    throw new Error(`slot matrix must have ${ROW_COUNT} rows`);
  }
  for (const row of matrix) {
    if (row.length !== REEL_COUNT) {
      throw new Error(`slot matrix must have ${REEL_COUNT} reels`);
    }
    for (const symbol of row) {
      assertSymbol(symbol);
    }
  }
}

export function isSlotSymbol(value: string): value is SlotSymbol {
  return SYMBOL_SET.has(value);
}

export function lineBetFromTotal(totalBet: number): number {
  if (!Number.isInteger(totalBet)) {
    throw new Error("total_bet must be an integer xu amount");
  }
  if (totalBet < MIN_TOTAL_BET || totalBet > MAX_TOTAL_BET) {
    throw new Error(`total_bet must be between ${MIN_TOTAL_BET} and ${MAX_TOTAL_BET}`);
  }
  if (totalBet % STAKE_STEP !== 0 || totalBet % LINE_COUNT !== 0) {
    throw new Error("total_bet must be a multiple of 50 and divisible by 25");
  }
  return totalBet / LINE_COUNT;
}

/** Visible window: strip[stop], strip[stop+1], strip[stop+2], wrapping at 32. */
export function windowFromStop(reelIndex: number, stop: number): [SlotSymbol, SlotSymbol, SlotSymbol] {
  if (!Number.isInteger(reelIndex) || reelIndex < 0 || reelIndex >= REEL_COUNT) {
    throw new Error(`reel index must be 0..${REEL_COUNT - 1}`);
  }
  assertStop(stop);
  const strip = REEL_STRIPS[reelIndex];
  if (!strip) {
    throw new Error(`missing reel strip ${reelIndex}`);
  }
  return [
    strip[stop]!,
    strip[(stop + 1) % STRIP_LENGTH]!,
    strip[(stop + 2) % STRIP_LENGTH]!
  ];
}

export function buildMatrix(stops: readonly number[]): SlotMatrix {
  if (stops.length !== REEL_COUNT) {
    throw new Error(`need ${REEL_COUNT} reel stops`);
  }
  const windows = stops.map((stop, reel) => windowFromStop(reel, stop));
  const matrix: SlotMatrix = [];
  for (let row = 0; row < ROW_COUNT; row += 1) {
    matrix.push(windows.map((window) => window[row]!));
  }
  return matrix;
}

/** Five independent stops in 0..31 from the shared CSPRNG. */
export function drawStops(): number[] {
  return Array.from({ length: REEL_COUNT }, () => csprngInt(0, STRIP_LENGTH));
}

export function generateMatrix(stops: readonly number[] = drawStops()): SlotSpin {
  return { stops: [...stops], matrix: buildMatrix(stops) };
}

export function symbolsOnLine(matrix: SlotMatrix, lineIndex: number): SlotSymbol[] {
  assertMatrix(matrix);
  const line = PAYLINES[lineIndex];
  if (!line) {
    throw new Error(`payline index must be 0..${LINE_COUNT - 1}`);
  }
  return line.map((row, reel) => matrix[row]![reel]!);
}

function payMultiplier(symbol: SlotSymbol, count: number): number {
  if (symbol === "SCATTER" || symbol === "BONUS") return 0;
  if (count !== 3 && count !== 4 && count !== 5) return 0;
  return PAYTABLE[symbol][count] ?? 0;
}

/**
 * Left-to-right line evaluation with Wild substitution.
 * Wild stands in for every line-paying symbol. Wild does not stand in for Scatter or Bonus.
 */
export function evaluateLine(symbols: readonly SlotSymbol[]): {
  symbol: SlotSymbol;
  count: 3 | 4 | 5;
  multiplier: number;
} | null {
  if (symbols.length !== REEL_COUNT) {
    throw new Error(`a payline has ${REEL_COUNT} symbols`);
  }
  for (const symbol of symbols) {
    assertSymbol(symbol);
  }

  const first = symbols[0]!;
  if (first === "SCATTER" || first === "BONUS") {
    return null;
  }

  let paying: SlotSymbol | undefined;
  for (const symbol of symbols) {
    if (symbol !== "WILD") {
      paying = symbol;
      break;
    }
  }
  if (paying === undefined) {
    paying = "WILD";
  }
  if (paying === "SCATTER" || paying === "BONUS") {
    return null;
  }

  let count = 0;
  for (const symbol of symbols) {
    if (symbol === "SCATTER" || symbol === "BONUS") break;
    if (symbol === paying || symbol === "WILD") {
      count += 1;
      continue;
    }
    break;
  }

  const multiplier = payMultiplier(paying, count);
  if (multiplier <= 0) return null;
  return { symbol: paying, count: count as 3 | 4 | 5, multiplier };
}

export function evaluatePaylines(matrix: SlotMatrix, totalBet: number): PaylineResult {
  assertMatrix(matrix);
  const lineBet = lineBetFromTotal(totalBet);
  const wins: LineWin[] = [];

  for (let index = 0; index < LINE_COUNT; index += 1) {
    const symbols = symbolsOnLine(matrix, index);
    const hit = evaluateLine(symbols);
    if (!hit) continue;
    wins.push({
      line: index + 1,
      symbol: hit.symbol,
      count: hit.count,
      multiplier: hit.multiplier,
      win: lineBet * hit.multiplier,
      symbols
    });
  }

  return {
    totalBet,
    lineBet,
    wins,
    totalWin: wins.reduce((sum, win) => sum + win.win, 0)
  };
}

/** Draw a 3x5 matrix with CSPRNG stops and score all 25 paylines. */
export function spinLines(totalBet: number): SlotSpin & PaylineResult {
  lineBetFromTotal(totalBet);
  const spin = generateMatrix();
  return { ...spin, ...evaluatePaylines(spin.matrix, totalBet) };
}
