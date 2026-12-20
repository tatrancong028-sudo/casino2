export const workerName = "slot";
export const games = ["slot"] as const;

export {
  LINE_COUNT,
  MAX_TOTAL_BET,
  MIN_TOTAL_BET,
  PAYLINES,
  PAYTABLE,
  REEL_COUNT,
  REEL_STRIPS,
  ROW_COUNT,
  SLOT_SYMBOLS,
  STAKE_STEP,
  STRIP_LENGTH,
  buildMatrix,
  drawStops,
  evaluateLine,
  evaluatePaylines,
  generateMatrix,
  isSlotSymbol,
  lineBetFromTotal,
  spinLines,
  symbolsOnLine,
  windowFromStop,
  type LineWin,
  type PaylineResult,
  type SlotMatrix,
  type SlotSpin,
  type SlotSymbol
} from "./slot/math.js";
