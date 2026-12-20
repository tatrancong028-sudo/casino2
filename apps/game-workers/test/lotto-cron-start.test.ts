import assert from "node:assert/strict";
import test from "node:test";
import { lottoBook, startGameWorkers, stopGameWorkers } from "../src/index.ts";

test("game-workers process entry starts the lotto cron and opens periods", () => {
  const handle = startGameWorkers();
  try {
    assert.ok(lottoBook.listPeriods().length > 0);
    assert.equal(typeof handle.stop, "function");
  } finally {
    stopGameWorkers();
  }
});
