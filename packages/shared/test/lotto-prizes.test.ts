import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  flattenPrizes,
  generateFastDrawBoard,
  generatePrizeBoard,
  parsePrizeBoard,
  prizeCount
} from "../src/lotto-prizes.ts";
import { LottoResultBook } from "../src/lotto-results.ts";

function sequenceDigits(start = 0): () => number {
  let n = start;
  return () => {
    const digit = n % 10;
    n += 1;
    return digit;
  };
}

test("fast draw board has 27 prizes with Miền Bắc digit lengths", () => {
  const board = generateFastDrawBoard(sequenceDigits());
  assert.equal(board.structure, "NORTH_27");
  assert.equal(prizeCount(board), 27);
  assert.equal(board.special.length, 5);
  assert.equal(board.first.length, 5);
  assert.equal(board.second.length, 2);
  assert.equal(board.third.length, 6);
  assert.equal(board.fourth.length, 4);
  assert.equal(board.fifth.length, 6);
  assert.equal(board.sixth.length, 3);
  assert.equal(board.seventh.length, 4);
  for (const prize of flattenPrizes(board)) {
    assert.match(prize, /^[0-9]+$/);
  }
});

test("SOUTH_18 board has 18 prizes and a 6-digit special", () => {
  const board = generatePrizeBoard("SOUTH_18", sequenceDigits(3));
  assert.equal(board.structure, "SOUTH_18");
  assert.equal(prizeCount(board), 18);
  assert.equal(board.special.length, 6);
  assert.equal(board.eighth.length, 2);
  parsePrizeBoard("SOUTH_18", board);
});

test("CSPRNG fast draws keep leading zeros and stay in range", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    const board = generateFastDrawBoard();
    seen.add(board.special);
    assert.equal(prizeCount(board), 27);
    assert.match(board.special, /^[0-9]{5}$/);
    assert.match(board.seventh[0] ?? "", /^[0-9]{2}$/);
  }
  assert.ok(seen.size > 1);
});

test("prize generator source uses CSPRNG and not Math.random", () => {
  const source = readFileSync(new URL("../src/lotto-prizes.ts", import.meta.url), "utf8");
  assert.match(source, /csprngInt/);
  assert.equal(/Math\.random\s*\(/.test(source), false);
});

test("incomplete or wrong-width boards are rejected", () => {
  const board = generateFastDrawBoard(sequenceDigits());
  assert.throws(() => parsePrizeBoard("NORTH_27", { ...board, seventh: ["12"] }), /exactly 4 prizes/);
  assert.throws(() => parsePrizeBoard("NORTH_27", { ...board, special: "1234" }), /exactly 5 digits/);
  assert.throws(() => parsePrizeBoard("SOUTH_18", board), /structure must be SOUTH_18/);
});

test("admin cannot enter a fast-draw board and region results stay pending until approve", async () => {
  const book = new LottoResultBook();
  const north = generatePrizeBoard("NORTH_27", sequenceDigits());
  const fast = await book.recordFastDraw({ product: "FAST_1M", periodKey: "fast-1" });
  assert.equal(fast.approvalStatus, "approved");
  assert.equal(fast.source, "csprng");
  assert.equal(prizeCount(fast.prizes), 27);
  const again = await book.recordFastDraw({ product: "FAST_1M", periodKey: "fast-1" });
  assert.equal(again.prizes.structure, "NORTH_27");
  assert.equal(fast.prizes.structure, "NORTH_27");
  if (again.prizes.structure === "NORTH_27" && fast.prizes.structure === "NORTH_27") {
    assert.equal(again.prizes.special, fast.prizes.special);
  }

  await assert.rejects(
    () =>
      book.enterRegionResult({
        product: "FAST_1M",
        periodKey: "fast-1",
        prizes: north,
        source: "admin_enter",
        actorUserId: "ops"
      }),
    /cannot be entered/
  );

  const pending = await book.enterRegionResult({
    product: "NORTH",
    periodKey: "2026-12-20",
    prizes: north,
    source: "admin_enter",
    actorUserId: "ops"
  });
  assert.equal(pending.approvalStatus, "pending");
  assert.equal(await book.isApproved({ product: "NORTH", periodKey: "2026-12-20" }), false);

  const approved = await book.approveRegionResult({
    product: "NORTH",
    periodKey: "2026-12-20",
    actorUserId: "root"
  });
  assert.equal(approved.approvalStatus, "approved");
  assert.equal(await book.isApproved({ product: "NORTH", periodKey: "2026-12-20" }), true);
  await assert.rejects(
    () =>
      book.enterRegionResult({
        product: "NORTH",
        periodKey: "2026-12-20",
        prizes: north,
        source: "admin_sync",
        actorUserId: "ops"
      }),
    /cannot be replaced/
  );
});
