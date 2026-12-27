import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { register } from "@casino/account";
import {
  BauCuaTableRegistry,
  createBauCuaSpotPublisher
} from "@casino/game-workers";
import { createPool, type DbPool } from "@casino/shared";
import WebSocket from "ws";
import { createWsGateway } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";
process.env.REDIS_URL ??= "redis://localhost:6379";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function createSession() {
  const username = unique("wsb");
  return register(pool, {
    username,
    email: `${username}@example.test`,
    password: "password1"
  });
}

function listenPort(gateway: ReturnType<typeof createWsGateway>) {
  const address = gateway.httpServer.address();
  if (!address || typeof address === "string") throw new Error("gateway address missing");
  return address.port;
}

function connect(port: number, token: string) {
  return new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`);
}

function waitForOpen(socket: WebSocket) {
  return new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", (error) => reject(error));
  });
}

function collectJson(socket: WebSocket) {
  const inbox: Record<string, unknown>[] = [];
  const waiters: Array<{
    predicate: (body: Record<string, unknown>) => boolean;
    resolve: (body: Record<string, unknown>) => void;
  }> = [];

  socket.on("message", (data) => {
    const body = JSON.parse(String(data)) as Record<string, unknown>;
    const index = waiters.findIndex((waiter) => waiter.predicate(body));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      waiter?.resolve(body);
      return;
    }
    inbox.push(body);
  });

  return {
    waitFor(
      predicate: (body: Record<string, unknown>) => boolean,
      timeoutMs = 2000
    ) {
      const existing = inbox.findIndex(predicate);
      if (existing >= 0) {
        const [body] = inbox.splice(existing, 1);
        return Promise.resolve(body as Record<string, unknown>);
      }
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("timed out waiting for websocket payload"));
        }, timeoutMs);
        waiters.push({
          predicate,
          resolve: (body) => {
            clearTimeout(timer);
            resolve(body);
          }
        });
      });
    }
  };
}

describe("BCU-T04 Bầu Cua WS bets and totals", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("WS bet locks xu and a room member receives the six spot totals", async () => {
    const publisher = await createBauCuaSpotPublisher({ instanceId: "ws-bcu" });
    const registry = new BauCuaTableRegistry({ pool, publisher });
    const tableId = unique("ws-table-");
    registry.open(tableId);

    const gateway = createWsGateway({ pool, bauCua: registry });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    try {
      const bettor = await createSession();
      const watcher = await createSession();
      const bettorSocket = connect(port, bettor.accessToken);
      const watcherSocket = connect(port, watcher.accessToken);
      const bettorInbox = collectJson(bettorSocket);
      const watcherInbox = collectJson(watcherSocket);
      await Promise.all([waitForOpen(bettorSocket), waitForOpen(watcherSocket)]);
      await bettorInbox.waitFor((body) => body.type === "connected");
      await watcherInbox.waitFor((body) => body.type === "connected");

      watcherSocket.send(JSON.stringify({ type: "join", roomId: tableId }));
      await watcherInbox.waitFor((body) => body.type === "joined" && body.roomId === tableId);

      const totalsPromise = watcherInbox.waitFor((body) => {
        const payload = body.payload as { type?: string } | undefined;
        return body.type === "message" && payload?.type === "bau-cua.spots";
      });

      bettorSocket.send(
        JSON.stringify({
          type: "bau-cua.bet",
          tableId,
          idempotencyKey: `ws-${bettor.user.id}`,
          spots: [
            { face: "TOM", amount: 30 },
            { face: "NAI", amount: 20 }
          ]
        })
      );

      const ack = await bettorInbox.waitFor(
        (body) => body.type === "bau-cua.bet.ok" || body.type === "error"
      );
      assert.equal(ack.type, "bau-cua.bet.ok", JSON.stringify(ack));
      const result = ack.result as {
        spots: number[];
        wallet: { available: string; locked: string };
        board: { outcome: unknown };
      };
      assert.deepEqual(result.spots, [0, 0, 30, 0, 0, 20]);
      assert.equal(result.wallet.available, "950");
      assert.equal(result.wallet.locked, "50");
      assert.equal(result.board.outcome, null);
      assert.equal(JSON.stringify(ack).includes('"dice"'), false);

      const fanout = await totalsPromise;
      const payload = fanout.payload as { spots: number[]; type: string };
      assert.equal(payload.type, "bau-cua.spots");
      assert.deepEqual(payload.spots, [0, 0, 30, 0, 0, 20]);
      const raw = JSON.stringify(fanout);
      assert.equal(raw.includes('"dice"'), false);
      assert.equal(raw.includes('"multiplier"'), false);

      bettorSocket.close();
      watcherSocket.close();
    } finally {
      await gateway.shutdown();
      await publisher.close();
    }
  });
});
