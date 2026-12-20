import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { csprngHex } from "./csprng.js";

export const SERVER_SEED_BYTES = 32;
export const SERVER_SEED_HASH_ALGO = "sha256" as const;

export type FairCommitment = {
  serverSeedHash: string;
};

export type FairReveal = {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
};

export type FairRoundPublic = FairCommitment & {
  revealed: boolean;
  clientSeed?: string;
  nonce?: number;
  serverSeed?: string;
};

export type FairVerifyInput = {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
};

function assertSeed(name: string, value: string): void {
  if (typeof value !== "string" || value.length === 0 || value.length > 256) {
    throw new Error(`${name} must be a non-empty string up to 256 characters`);
  }
}

function assertNonce(nonce: number): void {
  if (!Number.isInteger(nonce) || nonce < 0) {
    throw new Error("nonce must be an integer >= 0");
  }
}

/** SHA-256 hex of the raw server seed. Publish this before the round. */
export function hashServerSeed(serverSeed: string): string {
  assertSeed("serverSeed", serverSeed);
  return createHash(SERVER_SEED_HASH_ALGO).update(serverSeed, "utf8").digest("hex");
}

/**
 * Combine server seed, client seed, and nonce.
 * HMAC-SHA256(key = serverSeed, message = `${clientSeed}:${nonce}:${cursor}`).
 */
export function fairHmac(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  cursor = 0
): Buffer {
  assertSeed("serverSeed", serverSeed);
  assertSeed("clientSeed", clientSeed);
  assertNonce(nonce);
  if (!Number.isInteger(cursor) || cursor < 0) {
    throw new Error("cursor must be an integer >= 0");
  }
  return createHmac("sha256", serverSeed)
    .update(`${clientSeed}:${nonce}:${cursor}`, "utf8")
    .digest();
}

export function fairDigestHex(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  cursor = 0
): string {
  return fairHmac(serverSeed, clientSeed, nonce, cursor).toString("hex");
}

/**
 * Deterministic integer in `[0, maxExclusive)` from the combined seeds.
 * Rejection sampling over 4-byte HMAC windows to avoid modulo bias.
 */
export function fairInt(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  maxExclusive: number
): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error("maxExclusive must be a positive integer");
  }
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  let cursor = 0;
  for (;;) {
    const digest = fairHmac(serverSeed, clientSeed, nonce, cursor);
    for (let offset = 0; offset + 4 <= digest.length; offset += 4) {
      const value = digest.readUInt32BE(offset);
      if (value < limit) {
        return value % maxExclusive;
      }
    }
    cursor += 1;
  }
}

export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export type FairVerifyResult = {
  ok: boolean;
  reason?: string;
  digestHex?: string;
};

/** Recompute the server-seed hash and the combined digest. */
export function verifyFairRound(input: FairVerifyInput): FairVerifyResult {
  try {
    const expectedHash = hashServerSeed(input.serverSeed);
    if (!hashesEqual(expectedHash, input.serverSeedHash)) {
      return { ok: false, reason: "server seed does not match published hash" };
    }
    assertSeed("clientSeed", input.clientSeed);
    assertNonce(input.nonce);
    return {
      ok: true,
      digestHex: fairDigestHex(input.serverSeed, input.clientSeed, input.nonce)
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "invalid verify input"
    };
  }
}

export function verifyFairInt(
  input: FairVerifyInput & { maxExclusive: number; result: number }
): FairVerifyResult {
  const base = verifyFairRound(input);
  if (!base.ok) {
    return base;
  }
  const expected = fairInt(
    input.serverSeed,
    input.clientSeed,
    input.nonce,
    input.maxExclusive
  );
  if (expected !== input.result) {
    return { ok: false, reason: "result does not match combined seeds", digestHex: base.digestHex };
  }
  return base;
}

/**
 * One committed round: hash is public immediately; server seed stays hidden
 * until `reveal`. Client seed and nonce are bound at play time.
 */
export class FairRound {
  readonly serverSeedHash: string;
  readonly #serverSeed: string;
  #clientSeed: string | undefined;
  #nonce: number | undefined;
  #revealed = false;

  private constructor(serverSeed: string) {
    this.#serverSeed = serverSeed;
    this.serverSeedHash = hashServerSeed(serverSeed);
  }

  static open(serverSeed = csprngHex(SERVER_SEED_BYTES)): FairRound {
    return new FairRound(serverSeed);
  }

  /** Public commitment shown before the player acts. */
  commitment(): FairCommitment {
    return { serverSeedHash: this.serverSeedHash };
  }

  play(clientSeed: string, nonce: number): { digestHex: string } {
    if (this.#revealed) {
      throw new Error("round already revealed");
    }
    assertSeed("clientSeed", clientSeed);
    assertNonce(nonce);
    this.#clientSeed = clientSeed;
    this.#nonce = nonce;
    return {
      digestHex: fairDigestHex(this.#serverSeed, clientSeed, nonce)
    };
  }

  drawInt(clientSeed: string, nonce: number, maxExclusive: number): number {
    this.play(clientSeed, nonce);
    return fairInt(this.#serverSeed, clientSeed, nonce, maxExclusive);
  }

  reveal(): FairReveal {
    if (this.#clientSeed === undefined || this.#nonce === undefined) {
      throw new Error("round has no client seed and nonce yet");
    }
    this.#revealed = true;
    return {
      serverSeed: this.#serverSeed,
      serverSeedHash: this.serverSeedHash,
      clientSeed: this.#clientSeed,
      nonce: this.#nonce
    };
  }

  publicState(): FairRoundPublic {
    const state: FairRoundPublic = {
      serverSeedHash: this.serverSeedHash,
      revealed: this.#revealed
    };
    if (this.#clientSeed !== undefined) state.clientSeed = this.#clientSeed;
    if (this.#nonce !== undefined) state.nonce = this.#nonce;
    if (this.#revealed) state.serverSeed = this.#serverSeed;
    return state;
  }
}
