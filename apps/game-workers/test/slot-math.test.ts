import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  LINE_COUNT,
  PAYLINES,
  PAYTABLE,
  REEL_COUNT,
  REEL_STRIPS,
  ROW_COUNT,
  SLOT_SYMBOLS,
  STRIP_LENGTH,
  buildMatrix,
  drawStops,
  evaluateLine,
  evaluatePaylines,
  generateMatrix,
  lineBetFromTotal,
  spinLines,
  symbolsOnLine,
  windowFromStop,
  type SlotMatrix,
  type SlotSymbol
} from "../src/slot/math.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const spec = readFileSync(join(repoRoot, "docs/games/slot.md"), "utf8");
const mathSource = readFileSync(join(repoRoot, "apps/game-workers/src/slot/math.ts"), "utf8");

function parseSpecStrips(markdown: string): SlotSymbol[][] {
  const strips: SlotSymbol[][] = [];
  for (let reel = 1; reel <= REEL_COUNT; reel += 1) {
    const heading = `### Cuộn ${reel}`;
    const start = markdown.indexOf(heading);
    assert.ok(start >= 0, `spec missing ${heading}`);
    const fence = markdown.indexOf("```text", start);
    const end = markdown.indexOf("```", fence + 7);
    assert.ok(fence >= 0 && end > fence, `spec missing strip for reel ${reel}`);
    strips.push(markdown.slice(fence + 7, end).trim().split(/\s+/) as SlotSymbol[]);
  }
  return strips;
}

function parseSpecPaylines(markdown: string): number[][] {
  const section = markdown.slice(markdown.indexOf("## 4. 25 paylines"), markdown.indexOf("## 5. Paytable"));
  const lines: number[][] = [];
  for (const row of section.split("\n")) {
    const match = row.match(/^\|\s*(\d+)\s*\|\s*([0-2](?:\s+[0-2]){4})\s*\|$/);
    if (!match) continue;
    lines.push(match[2]!.split(/\s+/).map(Number));
  }
  return lines;
}

function blankMatrix(fill: SlotSymbol = "JACK"): SlotMatrix {
  return Array.from({ length: ROW_COUNT }, () => Array.from({ length: REEL_COUNT }, () => fill));
}

function placeLine(matrix: SlotMatrix, lineIndex: number, symbols: SlotSymbol[]): void {
  const line = PAYLINES[lineIndex]!;
  for (let reel = 0; reel < REEL_COUNT; reel += 1) {
    matrix[line[reel]!]![reel] = symbols[reel]!;
  }
}

test("reel strips match SL-T01 and each strip has 32 symbols", () => {
  const specStrips = parseSpecStrips(spec);
  assert.equal(REEL_STRIPS.length, REEL_COUNT);
  for (let reel = 0; reel < REEL_COUNT; reel += 1) {
    assert.equal(REEL_STRIPS[reel]!.length, STRIP_LENGTH);
    assert.deepEqual([...REEL_STRIPS[reel]!], specStrips[reel]);
  }
  assert.equal(REEL_STRIPS[0]!.includes("WILD"), false);
});

test("the 25 paylines match SL-T01", () => {
  const specLines = parseSpecPaylines(spec);
  assert.equal(PAYLINES.length, LINE_COUNT);
  assert.equal(specLines.length, LINE_COUNT);
  assert.deepEqual(
    PAYLINES.map((line) => [...line]),
    specLines
  );
});

test("generateMatrix builds a 3x5 window from reel stops, wrapping at 32", () => {
  const stops = [0, 1, 30, 31, 15];
  const { matrix } = generateMatrix(stops);
  assert.equal(matrix.length, ROW_COUNT);
  for (const row of matrix) {
    assert.equal(row.length, REEL_COUNT);
  }

  for (let reel = 0; reel < REEL_COUNT; reel += 1) {
    const window = windowFromStop(reel, stops[reel]!);
    assert.deepEqual(
      [matrix[0]![reel], matrix[1]![reel], matrix[2]![reel]],
      window
    );
    const strip = REEL_STRIPS[reel]!;
    const stop = stops[reel]!;
    assert.equal(window[0], strip[stop]);
    assert.equal(window[1], strip[(stop + 1) % STRIP_LENGTH]);
    assert.equal(window[2], strip[(stop + 2) % STRIP_LENGTH]);
  }

  const wrapped = windowFromStop(0, 31);
  assert.deepEqual(wrapped, [REEL_STRIPS[0]![31], REEL_STRIPS[0]![0], REEL_STRIPS[0]![1]]);
});

test("CSPRNG draws five stops in 0..31 and never uses Math.random", () => {
  assert.match(mathSource, /csprngInt/);
  assert.equal(mathSource.includes("Math.random"), false);

  const seen = new Set<number>();
  for (let i = 0; i < 80; i += 1) {
    const stops = drawStops();
    assert.equal(stops.length, REEL_COUNT);
    for (const stop of stops) {
      assert.equal(Number.isInteger(stop), true);
      assert.ok(stop >= 0 && stop < STRIP_LENGTH);
      seen.add(stop);
    }
    const spin = generateMatrix(stops);
    assert.equal(spin.matrix.length, 3);
    assert.equal(spin.matrix[0]!.length, 5);
  }
  assert.ok(seen.size > 1);

  const live = spinLines(50);
  assert.equal(live.matrix.length, 3);
  assert.equal(live.matrix.every((row) => row.length === 5), true);
  assert.equal(live.lineBet, 2);
});

test("line wins are scored left to right from the paytable", () => {
  assert.deepEqual(evaluateLine(["ACE", "ACE", "ACE", "KING", "KING"]), {
    symbol: "ACE",
    count: 3,
    multiplier: 20
  });
  assert.deepEqual(evaluateLine(["TEN", "TEN", "TEN", "TEN", "TEN"]), {
    symbol: "TEN",
    count: 5,
    multiplier: 80
  });
  assert.equal(evaluateLine(["KING", "KING", "ACE", "ACE", "ACE"]), null);
  assert.equal(evaluateLine(["ACE", "ACE", "KING", "ACE", "ACE"]), null);
  assert.equal(evaluateLine(["JACK", "JACK", "QUEEN", "QUEEN", "QUEEN"]), null);

  const matrix = blankMatrix("BONUS");
  placeLine(matrix, 0, ["SEVEN", "SEVEN", "SEVEN", "SEVEN", "BAR"]);
  const result = evaluatePaylines(matrix, 50);
  const line1 = result.wins.find((win) => win.line === 1);
  assert.ok(line1);
  assert.equal(line1.symbol, "SEVEN");
  assert.equal(line1.count, 4);
  assert.equal(line1.multiplier, PAYTABLE.SEVEN[4]);
  assert.equal(line1.win, 2 * 190);
});

test("Wild substitutes for line symbols and five Wilds pay the Wild prize", () => {
  assert.deepEqual(evaluateLine(["WILD", "WILD", "ACE", "KING", "ACE"]), {
    symbol: "ACE",
    count: 3,
    multiplier: 20
  });
  assert.deepEqual(evaluateLine(["ACE", "WILD", "ACE", "ACE", "KING"]), {
    symbol: "ACE",
    count: 4,
    multiplier: 55
  });
  assert.deepEqual(evaluateLine(["WILD", "WILD", "WILD", "WILD", "WILD"]), {
    symbol: "WILD",
    count: 5,
    multiplier: 1500
  });
  assert.equal(evaluateLine(["SCATTER", "ACE", "ACE", "ACE", "ACE"]), null);
  assert.equal(evaluateLine(["WILD", "WILD", "SCATTER", "ACE", "ACE"]), null);
  assert.equal(evaluateLine(["ACE", "WILD", "BONUS", "ACE", "ACE"]), null);
  assert.equal(evaluateLine(["BONUS", "WILD", "WILD", "WILD", "WILD"]), null);
});

test("evaluatePaylines scans every one of the 25 spec lines", () => {
  for (let index = 0; index < LINE_COUNT; index += 1) {
    const matrix = blankMatrix("SCATTER");
    placeLine(matrix, index, ["BAR", "BAR", "BAR", "KING", "QUEEN"]);
    const symbols = symbolsOnLine(matrix, index);
    assert.deepEqual(symbols, ["BAR", "BAR", "BAR", "KING", "QUEEN"]);

    const result = evaluatePaylines(matrix, 250);
    const hit = result.wins.find((win) => win.line === index + 1);
    assert.ok(hit, `expected a win on line ${index + 1}`);
    assert.equal(hit.symbol, "BAR");
    assert.equal(hit.count, 3);
    assert.equal(hit.multiplier, 40);
    assert.equal(hit.win, 10 * 40);
    assert.equal(result.lineBet, 10);
  }

  const allTen = blankMatrix("TEN");
  const stacked = evaluatePaylines(allTen, 50);
  assert.equal(stacked.wins.length, LINE_COUNT);
  assert.equal(
    stacked.wins.map((win) => win.line).join(","),
    Array.from({ length: LINE_COUNT }, (_, i) => i + 1).join(",")
  );
  assert.equal(stacked.totalWin, LINE_COUNT * 2 * PAYTABLE.TEN[5]!);
});

test("line wins add in virtual coins and reject a non-integer line bet", () => {
  assert.equal(lineBetFromTotal(50), 2);
  assert.throws(() => lineBetFromTotal(75), /multiple of 50/);
  const matrix = buildMatrix([0, 0, 0, 0, 0]);
  const scored = evaluatePaylines(matrix, 50);
  assert.equal(Number.isInteger(scored.totalWin), true);
  for (const win of scored.wins) {
    assert.equal(Number.isInteger(win.win), true);
  }
  assert.equal(SLOT_SYMBOLS.length, 12);
});
