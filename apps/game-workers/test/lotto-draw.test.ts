import assert from "node:assert/strict";
import test from "node:test";
import {
  LottoResultBook,
  generatePrizeBoard,
  prizeCount
} from "@casino/shared";
import { applyApprovedRegionResults, drawDueFastPeriods } from "../src/lotto/draw.ts";
import { LottoPeriodBook } from "../src/lotto/periods.ts";
import { fast1mPeriod, fast5mPeriod } from "../src/lotto/schedule.ts";
import { ictDate } from "../src/lotto/timezone.ts";

test("FAST_1M stays without a board before drawAt and results 27 CSPRNG prizes at draw", async () => {
  const drawAt = ictDate(2026, 12, 20, 12, 1, 0, 0);
  const window = fast1mPeriod(drawAt);
  const book = new LottoPeriodBook();
  const results = new LottoResultBook();
  book.upsertOpen(window, window.opensAt);
  book.tick(window.cutoffAt);
  const period = book.getPeriod("FAST_1M", window.periodKey);
  assert.ok(period);
  assert.equal(period.status, "CUTOFF");

  const beforeDraw = new Date(drawAt.getTime() - 1);
  assert.deepEqual(await drawDueFastPeriods(book, results, beforeDraw), []);
  assert.equal((await results.list()).length, 0);
  assert.equal(book.getPeriodById(period.id)?.status, "CUTOFF");

  const drawn = await drawDueFastPeriods(book, results, drawAt);
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0]?.source, "csprng");
  assert.equal(drawn[0]?.approvalStatus, "approved");
  assert.equal(prizeCount(drawn[0]!.prizes), 27);
  assert.equal(drawn[0]?.prizes.structure, "NORTH_27");
  assert.equal(book.getPeriodById(period.id)?.status, "RESULTED");

  const again = await drawDueFastPeriods(book, results, new Date(drawAt.getTime() + 1000));
  assert.deepEqual(again, []);
  const stored = await results.get({ product: "FAST_1M", periodKey: window.periodKey });
  assert.equal(
    stored?.prizes.structure === "NORTH_27" && drawn[0]?.prizes.structure === "NORTH_27"
      ? stored.prizes.special
      : "",
    drawn[0]?.prizes.structure === "NORTH_27" ? drawn[0].prizes.special : "missing"
  );
});

test("FAST_5M draws a 27-prize board and 3 miền periods are not auto-generated", async () => {
  const drawAt = ictDate(2026, 12, 20, 12, 5, 0, 0);
  const window = fast5mPeriod(drawAt);
  const book = new LottoPeriodBook();
  const results = new LottoResultBook();
  const noon = ictDate(2026, 12, 20, 12, 0, 0, 0);
  book.tick(noon);
  book.tick(window.cutoffAt);
  await drawDueFastPeriods(book, results, drawAt);

  const fast = await results.get({ product: "FAST_5M", periodKey: window.periodKey });
  assert.ok(fast);
  assert.equal(prizeCount(fast.prizes), 27);
  assert.equal(book.getPeriod("FAST_5M", window.periodKey)?.status, "RESULTED");

  const afterNorthDraw = ictDate(2026, 12, 20, 18, 15, 0, 0);
  book.tick(afterNorthDraw);
  await drawDueFastPeriods(book, results, afterNorthDraw);
  assert.equal((await results.list({ product: "NORTH" })).length, 0);
  assert.equal(book.getPeriod("NORTH", "2026-12-20")?.status, "CUTOFF");
});

test("3 miền period becomes RESULTED only after admin-approved boards", async () => {
  const book = new LottoPeriodBook();
  const results = new LottoResultBook();
  const afterCutoff = ictDate(2026, 12, 20, 16, 5, 0, 0);
  book.tick(afterCutoff);
  const period = book.getPeriod("SOUTH", "2026-12-20");
  assert.ok(period);
  assert.equal(period.status, "CUTOFF");

  const prizes = generatePrizeBoard("SOUTH_18");
  await results.enterRegionResult({
    product: "SOUTH",
    periodKey: "2026-12-20",
    station: "HCM",
    prizes,
    source: "admin_enter",
    actorUserId: "ops"
  });
  await assert.rejects(
    () => applyApprovedRegionResults(book, results, period.id),
    /waiting for admin approval/
  );
  assert.equal(book.getPeriodById(period.id)?.status, "CUTOFF");

  await results.approveRegionResult({
    product: "SOUTH",
    periodKey: "2026-12-20",
    station: "HCM",
    actorUserId: "root"
  });
  await applyApprovedRegionResults(book, results, period.id);
  assert.equal(book.getPeriodById(period.id)?.status, "RESULTED");
});
