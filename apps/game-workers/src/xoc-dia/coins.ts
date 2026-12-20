import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Four two-sided coins. Spec: RED or WHITE, each with probability 1/2. */
export const XOC_DIA_COIN_COUNT = 4;
export const XOC_DIA_FACES = ["RED", "WHITE"] as const;
export type XocDiaFace = (typeof XOC_DIA_FACES)[number];
export type XocDiaCoins = readonly [XocDiaFace, XocDiaFace, XocDiaFace, XocDiaFace];

export const SERVER_SEED_BYTES = 32;
export const SERVER_SEED_HASH_ALGO = "sha256" as const;

export type XocDiaFairCommitment = {
  serverSeedHash: string;
};

export type XocDiaFairReveal = {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  coins: XocDiaCoins;
};

export type XocDiaFairVerifyInput = {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  coins: readonly XocDiaFace[];
};

export type XocDiaFairVerifyResult = {
  ok: boolean;
  reason?: string;
};

export type XocDiaOutcome = {
  coins: XocDiaCoins;
  redCount: number;
  whiteCount: number;
  parity: "EVEN" | "ODD";
  matchingDoors: readonly string[];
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

/** Cryptographically secure bytes from Node `crypto` (CSPRNG). */
export function csprngBytes(size: number): Buffer {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error("csprngBytes size must be a positive integer");
  }
  return randomBytes(size);
}

/** Hex encoding of CSPRNG bytes. Default 32 bytes = 256-bit seed. */
export function csprngHex(size = SERVER_SEED_BYTES): string {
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

/** One coin from the CSPRNG: 0 = WHITE, 1 = RED. */
export function csprngCoin(): XocDiaFace {
  return csprngInt(0, 2) === 1 ? "RED" : "WHITE";
}

/** Four independent CSPRNG coins. Used as entropy; session results use the committed fair draw. */
export function generateFourCoinsCsprng(): XocDiaCoins {
  return [csprngCoin(), csprngCoin(), csprngCoin(), csprngCoin()];
}

/** SHA-256 hex of the raw server seed. Publish this before betting. */
export function hashServerSeed(serverSeed: string): string {
  assertSeed("serverSeed", serverSeed);
  return createHash(SERVER_SEED_HASH_ALGO).update(serverSeed, "utf8").digest("hex");
}

/**
 * HMAC-SHA256(key = serverSeed, message = `${clientSeed}:${nonce}:${cursor}`).
 * Same construction as the shared CORE-T26 provably fair module.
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

/**
 * Four independent coins from the committed seeds.
 * Coin `i` uses nonce `roundNonce * 4 + i` so each face is its own fair draw of `{0,1}`.
 */
export function drawFourCoins(
  serverSeed: string,
  clientSeed: string,
  nonce: number
): XocDiaCoins {
  assertNonce(nonce);
  const face = (index: number): XocDiaFace =>
    fairInt(serverSeed, clientSeed, nonce * XOC_DIA_COIN_COUNT + index, 2) === 1 ? "RED" : "WHITE";
  return [face(0), face(1), face(2), face(3)];
}

export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function coinsEqual(left: readonly XocDiaFace[], right: readonly XocDiaFace[]): boolean {
  if (left.length !== XOC_DIA_COIN_COUNT || right.length !== XOC_DIA_COIN_COUNT) {
    return false;
  }
  return left.every((face, index) => face === right[index]);
}

/** Recompute the server-seed hash and the four coins from the revealed seeds. */
export function verifyXocDiaRound(input: XocDiaFairVerifyInput): XocDiaFairVerifyResult {
  try {
    const expectedHash = hashServerSeed(input.serverSeed);
    if (!hashesEqual(expectedHash, input.serverSeedHash)) {
      return { ok: false, reason: "server seed does not match published hash" };
    }
    assertSeed("clientSeed", input.clientSeed);
    assertNonce(input.nonce);
    const expected = drawFourCoins(input.serverSeed, input.clientSeed, input.nonce);
    if (!coinsEqual(expected, input.coins)) {
      return { ok: false, reason: "coins do not match combined seeds" };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "invalid verify input"
    };
  }
}

export function classifyCoins(coins: XocDiaCoins): XocDiaOutcome {
  const redCount = coins.filter((face) => face === "RED").length;
  const whiteCount = XOC_DIA_COIN_COUNT - redCount;
  const matchingDoors: string[] = [];
  if (redCount === 4) matchingDoors.push("FOUR_RED");
  if (redCount === 3) matchingDoors.push("THREE_RED");
  if (redCount === 1) matchingDoors.push("THREE_WHITE");
  if (redCount === 0) matchingDoors.push("FOUR_WHITE");
  matchingDoors.push(redCount % 2 === 0 ? "EVEN" : "ODD");
  return {
    coins,
    redCount,
    whiteCount,
    parity: redCount % 2 === 0 ? "EVEN" : "ODD",
    matchingDoors
  };
}

/**
 * One committed Xóc Đĩa round.
 * Hash is public immediately; coins and server seed stay hidden until `reveal`.
 */
export class XocDiaFairRound {
  readonly serverSeedHash: string;
  readonly #serverSeed: string;
  readonly #coins: XocDiaCoins;
  #clientSeed: string | undefined;
  #nonce: number | undefined;
  #revealed = false;

  private constructor(serverSeed: string, coins: XocDiaCoins) {
    this.#serverSeed = serverSeed;
    this.serverSeedHash = hashServerSeed(serverSeed);
    this.#coins = coins;
  }

  static commit(options: {
    serverSeed?: string;
    clientSeed: string;
    nonce: number;
  }): XocDiaFairRound {
    const serverSeed = options.serverSeed ?? csprngHex(SERVER_SEED_BYTES);
    const coins = drawFourCoins(serverSeed, options.clientSeed, options.nonce);
    const round = new XocDiaFairRound(serverSeed, coins);
    round.#clientSeed = options.clientSeed;
    round.#nonce = options.nonce;
    return round;
  }

  commitment(): XocDiaFairCommitment {
    return { serverSeedHash: this.serverSeedHash };
  }

  hiddenCoins(): XocDiaCoins {
    return this.#coins;
  }

  reveal(): XocDiaFairReveal {
    if (this.#clientSeed === undefined || this.#nonce === undefined) {
      throw new Error("round has no client seed and nonce yet");
    }
    this.#revealed = true;
    return {
      serverSeed: this.#serverSeed,
      serverSeedHash: this.serverSeedHash,
      clientSeed: this.#clientSeed,
      nonce: this.#nonce,
      coins: this.#coins
    };
  }

  isRevealed(): boolean {
    return this.#revealed;
  }
}
