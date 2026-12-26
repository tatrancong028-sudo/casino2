import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { computeTimeOffset, serverNow } from "@casino/shared";

describe("client clock offset", () => {
  test("computes time-offset from a round trip sample", () => {
    const sample = {
      clientSendAt: 1_000,
      serverRecvAt: 1_100,
      serverSendAt: 1_105,
      clientRecvAt: 1_010
    };
    const result = computeTimeOffset(sample);
    assert.equal(result.offsetMs, 97.5);
    assert.equal(result.rttMs, 5);
    assert.equal(serverNow(result.offsetMs, 2_000), 2_097.5);
  });
});
