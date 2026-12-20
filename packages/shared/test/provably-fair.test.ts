import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  FairRound,
  fairInt,
  hashServerSeed,
  verifyFairInt,
  verifyFairRound
} from "../src/provably-fair.ts";

test("published hash is SHA-256 of the server seed and hides the seed", () => {
  const round = FairRound.open("server-seed-alpha");
  const publicCommitment = round.commitment();
  assert.equal(
    publicCommitment.serverSeedHash,
    createHash("sha256").update("server-seed-alpha", "utf8").digest("hex")
  );
  assert.equal(round.publicState().serverSeed, undefined);
  assert.equal(hashServerSeed("server-seed-alpha"), publicCommitment.serverSeedHash);
});

test("same client seed and nonce reproduce the same draw; a new nonce changes it", () => {
  const serverSeed = "ab".repeat(32);
  const a = fairInt(serverSeed, "client-a", 1, 1000);
  const b = fairInt(serverSeed, "client-a", 1, 1000);
  const c = fairInt(serverSeed, "client-a", 2, 1000);
  const d = fairInt(serverSeed, "client-b", 1, 1000);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

test("user can verify a revealed round and rejects a tampered hash or result", () => {
  const round = FairRound.open();
  const commitment = round.commitment();
  const result = round.drawInt("player-seed", 7, 37);
  const reveal = round.reveal();

  const ok = verifyFairInt({
    serverSeed: reveal.serverSeed,
    serverSeedHash: commitment.serverSeedHash,
    clientSeed: "player-seed",
    nonce: 7,
    maxExclusive: 37,
    result
  });
  assert.equal(ok.ok, true);

  const badHash = verifyFairRound({
    serverSeed: reveal.serverSeed,
    serverSeedHash: "00".repeat(32),
    clientSeed: "player-seed",
    nonce: 7
  });
  assert.equal(badHash.ok, false);

  const badResult = verifyFairInt({
    serverSeed: reveal.serverSeed,
    serverSeedHash: commitment.serverSeedHash,
    clientSeed: "player-seed",
    nonce: 7,
    maxExclusive: 37,
    result: (result + 1) % 37
  });
  assert.equal(badResult.ok, false);
});

test("changing the client seed fails verification of the original digest", () => {
  const round = FairRound.open("seed-for-verify");
  round.play("original-client", 3);
  const reveal = round.reveal();
  const verified = verifyFairRound({
    serverSeed: reveal.serverSeed,
    serverSeedHash: reveal.serverSeedHash,
    clientSeed: "other-client",
    nonce: 3
  });
  assert.equal(verified.ok, true);
  assert.notEqual(
    verified.digestHex,
    verifyFairRound({
      serverSeed: reveal.serverSeed,
      serverSeedHash: reveal.serverSeedHash,
      clientSeed: "original-client",
      nonce: 3
    }).digestHex
  );
});
