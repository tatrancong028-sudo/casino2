import { randomBytes, randomInt } from "node:crypto";

/** Cryptographically secure bytes from Node `crypto` (CSPRNG). */
export function csprngBytes(size: number): Buffer {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error("csprngBytes size must be a positive integer");
  }
  return randomBytes(size);
}

/** Hex encoding of CSPRNG bytes. Default 32 bytes = 256-bit seed. */
export function csprngHex(size = 32): string {
  return csprngBytes(size).toString("hex");
}

/**
 * Uniform integer in `[minInclusive, maxExclusive)` from the CSPRNG.
 * Uses `crypto.randomInt` (rejection sampling, no modulo bias).
 */
export function csprngInt(minInclusive: number, maxExclusive: number): number {
  if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
    throw new Error("csprngInt bounds must be integers");
  }
  if (maxExclusive <= minInclusive) {
    throw new Error("csprngInt requires maxExclusive > minInclusive");
  }
  return randomInt(minInclusive, maxExclusive);
}

/** Inclusive integer range. */
export function csprngIntInclusive(min: number, max: number): number {
  return csprngInt(min, max + 1);
}
