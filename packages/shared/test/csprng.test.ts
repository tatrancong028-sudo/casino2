import assert from "node:assert/strict";
import test from "node:test";
import { csprngBytes, csprngHex, csprngInt, csprngIntInclusive } from "../src/csprng.ts";

test("csprngBytes returns the requested length and is not constant", () => {
  const a = csprngBytes(32);
  const b = csprngBytes(32);
  assert.equal(a.length, 32);
  assert.equal(b.length, 32);
  assert.notEqual(a.toString("hex"), b.toString("hex"));
});

test("csprngHex default seed is 64 hex chars", () => {
  const seed = csprngHex();
  assert.match(seed, /^[0-9a-f]{64}$/);
});

test("csprngInt stays inside the half-open range", () => {
  for (let i = 0; i < 200; i += 1) {
    const value = csprngInt(0, 6);
    assert.ok(value >= 0 && value < 6);
  }
});

test("csprngIntInclusive includes both ends over many draws", () => {
  const seen = new Set<number>();
  for (let i = 0; i < 400; i += 1) {
    seen.add(csprngIntInclusive(1, 3));
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3]);
});
