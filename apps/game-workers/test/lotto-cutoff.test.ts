import assert from "node:assert/strict";
import test from "node:test";
import { LottoPeriodBook, CutoffError } from "../src/lotto/periods.ts";
import { ictDate } from "../src/lotto/timezone.ts";
import { fast1mPeriod, fast5mPeriod, regionPeriodForDay } from "../src/lotto/schedule.ts";

function bookAt(now: Date): LottoPeriodBook {
  const book = new LottoPeriodBook();
  book.tick(now);
  return book;
}

test("Miền Nam accepts a ticket 1ms before 16:05:00 and rejects at cut-off", () => {
  const before = ictDate(2026, 12, 20, 16, 4, 59, 999);
  const cutoff = ictDate(2026, 12, 20, 16, 5, 0, 0);
  const book = bookAt(before);
  const period = book.openPeriodForBets("SOUTH", before);
  assert.ok(period);
  const ticket = book.acceptTicket(period.id, "user-1", before);
  assert.equal(ticket.status, "accepted");

  book.tick(cutoff);
  assert.equal(book.getPeriod("SOUTH", "2026-12-20")?.status, "CUTOFF");
  assert.throws(() => book.acceptTicket(period.id, "user-2", cutoff), CutoffError);
  assert.throws(() => book.cancelTicket(ticket.id, "user-1", cutoff), /after cut-off/);
});

test("cancel before cut-off succeeds", () => {
  const now = ictDate(2026, 12, 20, 16, 4, 0, 0);
  const book = bookAt(now);
  const period = book.openPeriodForBets("SOUTH", now);
  assert.ok(period);
  const ticket = book.acceptTicket(period.id, "user-1", now);
  const cancelled = book.cancelTicket(ticket.id, "user-1", now);
  assert.equal(cancelled.status, "cancelled");
});

test("Miền Trung cut-off is 17:05:00 and Miền Bắc is 18:05:00", () => {
  const trungBefore = ictDate(2026, 12, 20, 17, 4, 59, 999);
  const trungCut = ictDate(2026, 12, 20, 17, 5, 0, 0);
  const bacCut = ictDate(2026, 12, 20, 18, 5, 0, 0);
  const book = bookAt(trungBefore);
  const trung = book.openPeriodForBets("CENTRAL", trungBefore);
  assert.ok(trung);
  book.acceptTicket(trung.id, "user-1", trungBefore);
  book.tick(trungCut);
  assert.throws(() => book.acceptTicket(trung.id, "user-2", trungCut), CutoffError);

  const bacOpen = ictDate(2026, 12, 20, 18, 4, 59, 999);
  book.tick(bacOpen);
  const bac = book.openPeriodForBets("NORTH", bacOpen);
  assert.ok(bac);
  book.acceptTicket(bac.id, "user-3", bacOpen);
  book.tick(bacCut);
  assert.throws(() => book.acceptTicket(bac.id, "user-4", bacCut), CutoffError);
});

test("FAST_1M cut-off at second 50 rejects the draw at the next minute", () => {
  const draw = ictDate(2026, 12, 20, 12, 1, 0, 0);
  const window = fast1mPeriod(draw);
  assert.equal(window.cutoffAt.getTime(), ictDate(2026, 12, 20, 12, 0, 50, 0).getTime());

  const before = ictDate(2026, 12, 20, 12, 0, 49, 999);
  const book = bookAt(before);
  const period = book.getPeriod("FAST_1M", draw.toISOString());
  assert.ok(period);
  assert.equal(period.status, "OPEN");
  const ticket = book.acceptTicket(period.id, "user-1", before);

  const cutoff = ictDate(2026, 12, 20, 12, 0, 50, 0);
  book.tick(cutoff);
  assert.equal(book.getPeriod("FAST_1M", draw.toISOString())?.status, "CUTOFF");
  assert.throws(() => book.acceptTicket(period.id, "user-2", cutoff), CutoffError);
  assert.throws(() => book.cancelTicket(ticket.id, "user-1", cutoff), CutoffError);

  const next = book.openPeriodForBets("FAST_1M", cutoff);
  assert.ok(next);
  assert.equal(next.drawAt.getTime(), ictDate(2026, 12, 20, 12, 2, 0, 0).getTime());
  book.acceptTicket(next.id, "user-2", cutoff);
});

test("FAST_5M cut-off is 20 seconds before the 5-minute draw", () => {
  const draw = ictDate(2026, 12, 20, 12, 5, 0, 0);
  const window = fast5mPeriod(draw);
  assert.equal(window.cutoffAt.getTime(), ictDate(2026, 12, 20, 12, 4, 40, 0).getTime());

  const before = ictDate(2026, 12, 20, 12, 4, 39, 999);
  const book = bookAt(before);
  const period = book.getPeriod("FAST_5M", draw.toISOString());
  assert.ok(period);
  book.acceptTicket(period.id, "user-1", before);

  const cutoff = ictDate(2026, 12, 20, 12, 4, 40, 0);
  book.tick(cutoff);
  assert.throws(() => book.acceptTicket(period.id, "user-2", cutoff), CutoffError);

  const next = book.openPeriodForBets("FAST_5M", cutoff);
  assert.ok(next);
  assert.equal(next.drawAt.getTime(), ictDate(2026, 12, 20, 12, 10, 0, 0).getTime());
});

test("region windows use Asia/Ho_Chi_Minh cut-off clocks from the spec", () => {
  const day = { year: 2026, month: 12, day: 20, hour: 0, minute: 0, second: 0, millisecond: 0 };
  assert.equal(
    regionPeriodForDay("SOUTH", day).cutoffAt.getTime(),
    ictDate(2026, 12, 20, 16, 5, 0, 0).getTime()
  );
  assert.equal(
    regionPeriodForDay("CENTRAL", day).cutoffAt.getTime(),
    ictDate(2026, 12, 20, 17, 5, 0, 0).getTime()
  );
  assert.equal(
    regionPeriodForDay("NORTH", day).cutoffAt.getTime(),
    ictDate(2026, 12, 20, 18, 5, 0, 0).getTime()
  );
});
