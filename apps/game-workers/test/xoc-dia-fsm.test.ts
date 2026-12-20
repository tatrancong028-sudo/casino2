import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  AbstractSessionFsm,
  XocDiaFsmError,
  XOC_DIA_HOUSE_PHASE,
  XOC_DIA_PHASE_MS,
  XOC_DIA_PHASES,
  XOC_DIA_SESSION_MS,
  classifyCoins,
  createXocDiaSessionFsm,
  drawFourCoins,
  generateFourCoinsCsprng,
  hashServerSeed,
  isLegalXocDiaTransition,
  legalNextXocDiaPhase,
  verifyXocDiaRound,
  xocDiaPhaseAtElapsed,
  type XocDiaFace,
  type XocDiaPhase
} from "../src/index.js";

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

const LEGAL_CYCLE: Array<[XocDiaPhase, XocDiaPhase]> = [
  ["SHAKING", "BETTING"],
  ["BETTING", "LOCKING"],
  ["LOCKING", "OPENING"],
  ["OPENING", "SHAKING"]
];

describe("XD-T03 Xóc Đĩa session FSM", () => {
  test("inherits AbstractSessionFsm and starts in SHAKING", () => {
    const fsm = createXocDiaSessionFsm({ tableId: tableId("xd") });
    assert.equal(fsm instanceof AbstractSessionFsm, true);
    assert.equal(fsm.game, "xoc-dia");
    assert.equal(fsm.getGamePhase(), "SHAKING");
    assert.equal(fsm.getHousePhase(), "BETTING");
    assert.equal(fsm.canAcceptBets(), false);
    assert.equal(fsm.getRound(), 1);
    assert.equal(fsm.gameSnapshot().durationMs, XOC_DIA_PHASE_MS.SHAKING);
  });

  test("legal cycle is SHAKING -> BETTING -> LOCKING -> OPENING, then next SHAKING", () => {
    const fsm = createXocDiaSessionFsm({ tableId: tableId("xd") });
    const seen: XocDiaPhase[] = [fsm.getGamePhase()];

    for (const [from, to] of LEGAL_CYCLE) {
      assert.equal(fsm.getGamePhase(), from);
      assert.equal(fsm.canTransitionGame(to), true);
      const event = fsm.transitionGame(to);
      assert.equal(event.previousPhase, from);
      assert.equal(event.phase, to);
      assert.equal(fsm.getGamePhase(), to);
      assert.equal(fsm.canAcceptBets(), to === "BETTING");
      seen.push(event.phase);
    }

    assert.deepEqual(seen, ["SHAKING", "BETTING", "LOCKING", "OPENING", "SHAKING"]);
    assert.equal(fsm.getRound(), 2);
    assert.equal(fsm.getHousePhase(), "BETTING");
  });

  test("maps Xóc Đĩa phases onto the shared house FSM, including shaking", () => {
    const fsm = createXocDiaSessionFsm({ tableId: tableId("map") });
    assert.equal(fsm.getGamePhase(), "SHAKING");
    assert.equal(fsm.getHousePhase(), XOC_DIA_HOUSE_PHASE.SHAKING);
    assert.equal(fsm.canAcceptBets(), false);

    fsm.startBetting();
    assert.equal(fsm.getGamePhase(), "BETTING");
    assert.equal(fsm.getHousePhase(), XOC_DIA_HOUSE_PHASE.BETTING);
    assert.equal(fsm.canAcceptBets(), true);

    fsm.lock();
    assert.equal(fsm.getGamePhase(), "LOCKING");
    assert.equal(fsm.getHousePhase(), XOC_DIA_HOUSE_PHASE.LOCKING);
    assert.equal(fsm.canAcceptBets(), false);

    fsm.open();
    assert.equal(fsm.getGamePhase(), "OPENING");
    assert.equal(fsm.getHousePhase(), XOC_DIA_HOUSE_PHASE.OPENING);
    assert.equal(fsm.getPhase(), "PAYOUT");

    fsm.shake();
    assert.equal(fsm.getGamePhase(), "SHAKING");
    assert.equal(fsm.getHousePhase(), "BETTING");
    assert.equal(fsm.getRound(), 2);
  });

  test("named helpers walk the same Xóc Đĩa cycle", () => {
    const fsm = createXocDiaSessionFsm({ tableId: tableId("helpers") });
    assert.equal(fsm.startBetting().phase, "BETTING");
    assert.equal(fsm.lock().phase, "LOCKING");
    assert.equal(fsm.reveal().phase, "PAYOUT");
    assert.equal(fsm.getGamePhase(), "OPENING");
    assert.equal(fsm.nextRound().phase, "BETTING");
    assert.equal(fsm.getGamePhase(), "SHAKING");
  });

  test("every illegal Xóc Đĩa transition is rejected and leaves the phase unchanged", () => {
    for (const from of XOC_DIA_PHASES) {
      const fsm = createXocDiaSessionFsm({ tableId: tableId("illegal") });
      while (fsm.getGamePhase() !== from) fsm.advanceGame();

      for (const to of XOC_DIA_PHASES) {
        if (isLegalXocDiaTransition(from, to)) continue;
        const round = fsm.getRound();
        const house = fsm.getHousePhase();
        assert.equal(fsm.canTransitionGame(to), false);
        assert.throws(
          () => fsm.transitionGame(to),
          (error: unknown) => {
            assert.equal(error instanceof XocDiaFsmError, true);
            const fsmError = error as XocDiaFsmError;
            assert.equal(fsmError.code, "ILLEGAL_XOC_DIA_TRANSITION");
            assert.equal(fsmError.from, from);
            assert.equal(fsmError.to, to);
            return true;
          }
        );
        assert.equal(fsm.getGamePhase(), from);
        assert.equal(fsm.getHousePhase(), house);
        assert.equal(fsm.getRound(), round);
      }

      assert.equal(fsm.advanceGame().phase, legalNextXocDiaPhase(from));
    }
  });

  test("skipping LOCKING or going backward is rejected", () => {
    const fsm = createXocDiaSessionFsm({ tableId: tableId("skip") });
    assert.throws(() => fsm.transitionGame("LOCKING"), XocDiaFsmError);
    assert.throws(() => fsm.transitionGame("OPENING"), XocDiaFsmError);
    fsm.startBetting();
    assert.throws(() => fsm.transitionGame("SHAKING"), XocDiaFsmError);
    assert.throws(() => fsm.transitionGame("OPENING"), XocDiaFsmError);
    fsm.lock();
    assert.throws(() => fsm.transitionGame("BETTING"), XocDiaFsmError);
    fsm.open();
    assert.throws(() => fsm.transitionGame("LOCKING"), XocDiaFsmError);
    assert.equal(fsm.getGamePhase(), "OPENING");
  });

  test("P0 clock maps elapsed milliseconds onto SHAKING, BETTING, LOCKING, OPENING", () => {
    assert.equal(
      XOC_DIA_PHASE_MS.SHAKING +
        XOC_DIA_PHASE_MS.BETTING +
        XOC_DIA_PHASE_MS.LOCKING +
        XOC_DIA_PHASE_MS.OPENING,
      XOC_DIA_SESSION_MS
    );
    assert.equal(xocDiaPhaseAtElapsed(0), "SHAKING");
    assert.equal(xocDiaPhaseAtElapsed(1_999), "SHAKING");
    assert.equal(xocDiaPhaseAtElapsed(2_000), "BETTING");
    assert.equal(xocDiaPhaseAtElapsed(31_999), "BETTING");
    assert.equal(xocDiaPhaseAtElapsed(32_000), "LOCKING");
    assert.equal(xocDiaPhaseAtElapsed(34_999), "LOCKING");
    assert.equal(xocDiaPhaseAtElapsed(35_000), "OPENING");
    assert.equal(xocDiaPhaseAtElapsed(44_999), "OPENING");
    assert.equal(xocDiaPhaseAtElapsed(45_000), "SHAKING");
  });
});

describe("XD-T03 four-coin CSPRNG and provably fair hash", () => {
  test("CSPRNG draws four RED or WHITE coins and source does not use Math.random", () => {
    const coins = generateFourCoinsCsprng();
    assert.equal(coins.length, 4);
    for (const face of coins) {
      assert.equal(face === "RED" || face === "WHITE", true);
    }

    const coinsSource = readFileSync(
      fileURLToPath(new URL("../src/xoc-dia/coins.ts", import.meta.url)),
      "utf8"
    );
    const fsmSource = readFileSync(
      fileURLToPath(new URL("../src/xoc-dia/fsm.ts", import.meta.url)),
      "utf8"
    );
    assert.equal(coinsSource.includes("Math.random"), false);
    assert.equal(fsmSource.includes("Math.random"), false);
    assert.equal(coinsSource.includes("randomInt"), true);
    assert.equal(coinsSource.includes("randomBytes"), true);
  });

  test("SHAKING commits four coins and publishes SHA-256 before betting", () => {
    const serverSeed = "11".repeat(32);
    const clientSeed = "table-main";
    const fsm = createXocDiaSessionFsm({
      tableId: tableId("commit"),
      sessionId: "session-xd",
      serverSeed,
      clientSeed
    });

    const hash = fsm.serverSeedHash();
    assert.equal(hash, hashServerSeed(serverSeed));
    assert.equal(hash.length, 64);
    assert.equal(fsm.visibleCoins(), null);
    assert.equal(fsm.gameSnapshot().coins, null);
    assert.throws(() => fsm.revealedFair(), XocDiaFsmError);

    fsm.startBetting();
    assert.equal(fsm.serverSeedHash(), hash);
    assert.equal(fsm.visibleCoins(), null);

    fsm.lock();
    assert.equal(fsm.visibleCoins(), null);

    fsm.open();
    const opened = fsm.revealedFair();
    const expected = drawFourCoins(serverSeed, clientSeed, 1);
    assert.deepEqual(opened.coins, expected);
    assert.deepEqual(fsm.visibleCoins(), expected);
    assert.equal(opened.fair.serverSeed, serverSeed);
    assert.equal(opened.fair.serverSeedHash, hash);
    assert.equal(opened.fair.clientSeed, clientSeed);
    assert.equal(opened.fair.nonce, 1);
    assert.equal(
      verifyXocDiaRound({
        serverSeed,
        serverSeedHash: hash,
        clientSeed,
        nonce: 1,
        coins: opened.coins
      }).ok,
      true
    );
  });

  test("verify rejects a tampered hash or tampered coins", () => {
    const serverSeed = "22".repeat(32);
    const clientSeed = "player-seed";
    const coins = drawFourCoins(serverSeed, clientSeed, 7);
    const hash = hashServerSeed(serverSeed);

    assert.equal(
      verifyXocDiaRound({
        serverSeed,
        serverSeedHash: hash,
        clientSeed,
        nonce: 7,
        coins
      }).ok,
      true
    );
    assert.equal(
      verifyXocDiaRound({
        serverSeed,
        serverSeedHash: "00".repeat(32),
        clientSeed,
        nonce: 7,
        coins
      }).ok,
      false
    );
    const flipped: XocDiaFace[] = [...coins];
    flipped[0] = flipped[0] === "RED" ? "WHITE" : "RED";
    assert.equal(
      verifyXocDiaRound({
        serverSeed,
        serverSeedHash: hash,
        clientSeed,
        nonce: 7,
        coins: flipped
      }).ok,
      false
    );
  });

  test("same seeds and nonce always produce the same four coins", () => {
    const a = drawFourCoins("aa".repeat(32), "client", 3);
    const b = drawFourCoins("aa".repeat(32), "client", 3);
    assert.deepEqual(a, b);
    let differed = false;
    for (let nonce = 4; nonce < 20; nonce += 1) {
      const other = drawFourCoins("aa".repeat(32), "client", nonce);
      if (other.join(",") !== a.join(",")) {
        differed = true;
        break;
      }
    }
    assert.equal(differed, true);
  });

  test("classifies red_count into Chẵn/Lẻ and vị doors", () => {
    assert.deepEqual(classifyCoins(["RED", "RED", "RED", "RED"]).matchingDoors, ["FOUR_RED", "EVEN"]);
    assert.deepEqual(classifyCoins(["RED", "RED", "RED", "WHITE"]).matchingDoors, ["THREE_RED", "ODD"]);
    assert.deepEqual(classifyCoins(["RED", "RED", "WHITE", "WHITE"]).matchingDoors, ["EVEN"]);
    assert.deepEqual(classifyCoins(["RED", "WHITE", "WHITE", "WHITE"]).matchingDoors, [
      "THREE_WHITE",
      "ODD"
    ]);
    assert.deepEqual(classifyCoins(["WHITE", "WHITE", "WHITE", "WHITE"]).matchingDoors, [
      "FOUR_WHITE",
      "EVEN"
    ]);
  });

  test("next round commits a new hash and hides the new coins", () => {
    const fsm = createXocDiaSessionFsm({
      tableId: tableId("next"),
      serverSeed: "33".repeat(32),
      clientSeed: "table"
    });
    const firstHash = fsm.serverSeedHash();
    fsm.startBetting();
    fsm.lock();
    fsm.open();
    fsm.shake();
    assert.equal(fsm.getGamePhase(), "SHAKING");
    assert.equal(fsm.getRound(), 2);
    assert.notEqual(fsm.serverSeedHash(), firstHash);
    assert.equal(fsm.visibleCoins(), null);
    assert.equal(fsm.canAcceptBets(), false);
  });
});
