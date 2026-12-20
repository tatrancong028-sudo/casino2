import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createClient, type RedisClientType } from "redis";
import {
  HOUSE_SESSION_GAMES,
  SESSION_PHASES,
  AbstractSessionFsm,
  SessionFsmError,
  createHouseSessionFsm,
  createHouseSessionFsms,
  createSessionBroadcaster,
  isLegalTransition,
  legalNextPhase,
  tableChannel,
  type HouseSessionGame,
  type SessionPhase,
  type SessionPhaseFanout,
  type SessionTransition
} from "../src/index.js";

process.env.REDIS_URL ??= "redis://localhost:6379";

const LEGAL_CYCLE: Array<[SessionPhase, SessionPhase]> = [
  ["BETTING", "LOCKING"],
  ["LOCKING", "REVEALING"],
  ["REVEALING", "PAYOUT"],
  ["PAYOUT", "BETTING"]
];

function tableId(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe("CORE-T27 house session FSM", () => {
  test("legal cycle is BETTING -> LOCKING -> REVEALING -> PAYOUT, then next BETTING", () => {
    const fsm = createHouseSessionFsm({ game: "tai-xiu", tableId: tableId("tx") });
    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.canAcceptBets(), true);
    assert.equal(fsm.getRound(), 1);

    for (const [from, to] of LEGAL_CYCLE) {
      assert.equal(fsm.getPhase(), from);
      assert.equal(fsm.canTransition(to), true);
      const event = fsm.transition(to);
      assert.equal(event.previousPhase, from);
      assert.equal(event.phase, to);
      assert.equal(fsm.getPhase(), to);
      assert.equal(fsm.canAcceptBets(), to === "BETTING");
    }

    assert.equal(fsm.getPhase(), "BETTING");
    assert.equal(fsm.getRound(), 2);
  });

  test("advance walks the same legal cycle for every house session game", () => {
    const machines = createHouseSessionFsms(tableId("shared"));
    assert.deepEqual(Object.keys(machines).sort(), [...HOUSE_SESSION_GAMES].sort());

    for (const game of HOUSE_SESSION_GAMES) {
      const fsm = machines[game];
      assert.equal(fsm.game, game);
      assert.equal(fsm instanceof AbstractSessionFsm, true);
      const seen: SessionPhase[] = [fsm.getPhase()];
      for (let step = 0; step < 4; step += 1) {
        const event = fsm.advance();
        seen.push(event.phase);
      }
      assert.deepEqual(seen, ["BETTING", "LOCKING", "REVEALING", "PAYOUT", "BETTING"]);
    }
  });

  test("named helpers follow the shared lifecycle", () => {
    const fsm = createHouseSessionFsm({ game: "baccarat", tableId: tableId("bc") });
    assert.equal(fsm.lock().phase, "LOCKING");
    assert.equal(fsm.canAcceptBets(), false);
    assert.equal(fsm.reveal().phase, "REVEALING");
    assert.equal(fsm.payout().phase, "PAYOUT");
    assert.equal(fsm.nextRound().phase, "BETTING");
    assert.equal(fsm.canAcceptBets(), true);
  });

  test("every illegal transition is rejected and leaves the phase unchanged", () => {
    for (const game of HOUSE_SESSION_GAMES) {
      for (const from of SESSION_PHASES) {
        const fsm = createHouseSessionFsm({ game, tableId: tableId(game) });
        while (fsm.getPhase() !== from) fsm.advance();

        for (const to of SESSION_PHASES) {
          if (isLegalTransition(from, to)) continue;
          const round = fsm.getRound();
          assert.equal(fsm.canTransition(to), false);
          assert.throws(
            () => fsm.transition(to),
            (error: unknown) => {
              assert.equal(error instanceof SessionFsmError, true);
              const fsmError = error as SessionFsmError;
              assert.equal(fsmError.code, "ILLEGAL_SESSION_TRANSITION");
              assert.equal(fsmError.from, from);
              assert.equal(fsmError.to, to);
              return true;
            }
          );
          assert.equal(fsm.getPhase(), from);
          assert.equal(fsm.getRound(), round);
        }

        assert.equal(fsm.advance().phase, legalNextPhase(from));
      }
    }
  });

  test("skipping LOCKING or going backward is rejected", () => {
    const fsm = createHouseSessionFsm({ game: "xoc-dia", tableId: tableId("xd") });
    assert.throws(() => fsm.transition("REVEALING"), SessionFsmError);
    assert.throws(() => fsm.transition("PAYOUT"), SessionFsmError);
    fsm.lock();
    assert.throws(() => fsm.transition("BETTING"), SessionFsmError);
    assert.throws(() => fsm.transition("PAYOUT"), SessionFsmError);
    fsm.reveal();
    assert.throws(() => fsm.transition("LOCKING"), SessionFsmError);
    fsm.payout();
    assert.throws(() => fsm.transition("REVEALING"), SessionFsmError);
    assert.equal(fsm.getPhase(), "PAYOUT");
  });

  test("non-house games cannot open this FSM", () => {
    assert.throws(
      () => createHouseSessionFsm({ game: "slot" as HouseSessionGame, tableId: tableId("slot") }),
      (error: unknown) => error instanceof SessionFsmError && error.code === "UNKNOWN_SESSION_GAME"
    );
    assert.throws(
      () => createHouseSessionFsm({ game: "lo-de" as HouseSessionGame, tableId: tableId("ld") }),
      (error: unknown) => error instanceof SessionFsmError && error.code === "UNKNOWN_SESSION_GAME"
    );
  });
});

describe("CORE-T27 session phase fan-out", () => {
  let subscriber: RedisClientType;
  let broadcaster: Awaited<ReturnType<typeof createSessionBroadcaster>>;

  before(async () => {
    subscriber = createClient({ url: process.env.REDIS_URL }) as RedisClientType;
    await subscriber.connect();
    broadcaster = await createSessionBroadcaster({ instanceId: "fsm-test" });
  });

  after(async () => {
    await broadcaster.close();
    if (subscriber.isOpen) await subscriber.quit();
  });

  test("a legal transition publishes a room fan-out the WS gateway can deliver", async () => {
    const id = tableId("fanout");
    const channel = tableChannel(id);
    const received: SessionPhaseFanout[] = [];
    await subscriber.subscribe(channel, (raw) => {
      received.push(JSON.parse(raw) as SessionPhaseFanout);
    });

    const fsm = createHouseSessionFsm({ game: "bau-cua", tableId: id, sessionId: "session-1" });
    const transition: SessionTransition = fsm.lock();
    const published = await broadcaster.publish(transition);
    assert.equal(published >= 1, true);

    const deadline = Date.now() + 2000;
    while (received.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    assert.equal(received.length, 1);
    const message = received[0];
    assert.equal(message.target, "room");
    assert.equal(message.roomId, id);
    assert.equal(message.originInstanceId, "fsm-test");
    assert.equal(message.payload.type, "session.phase");
    assert.equal(message.payload.game, "bau-cua");
    assert.equal(message.payload.sessionId, "session-1");
    assert.equal(message.payload.previousPhase, "BETTING");
    assert.equal(message.payload.phase, "LOCKING");
    assert.equal(message.payload.acceptsBets, false);

    await subscriber.unsubscribe(channel);
  });
});
