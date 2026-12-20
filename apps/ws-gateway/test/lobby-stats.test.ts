import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { register } from "@casino/account";
import { WS_EVENTS, createPool, type DbPool } from "@casino/shared";
import { createWsClient } from "@casino/ws-sdk";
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

function listenPort(gateway: ReturnType<typeof createWsGateway>) {
  const address = gateway.httpServer.address();
  if (!address || typeof address === "string") throw new Error("gateway address missing");
  return address.port;
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

describe("ws gateway lobby stats", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("SDK receives live online counts from the gateway", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);

    const first = await register(pool, {
      username: unique("lb"),
      email: `${unique("lb")}@example.test`,
      password: "password1"
    });
    const second = await register(pool, {
      username: unique("lb"),
      email: `${unique("lb")}@example.test`,
      password: "password1"
    });

    const clientA = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: first.accessToken,
      heartbeatIntervalMs: 0
    });
    const clientB = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: second.accessToken,
      heartbeatIntervalMs: 0
    });

    let latestOnline = 0;
    let taiXiu = 0;
    clientA.on(WS_EVENTS.CONNECTED, (message) => {
      const payload = message.payload as { lobby?: { online?: number } };
      if (typeof payload.lobby?.online === "number") latestOnline = payload.lobby.online;
    });
    clientA.on(WS_EVENTS.LOBBY_STATS, (message) => {
      const payload = message.payload as { online?: number; games?: { "tai-xiu"?: number } };
      if (typeof payload.online === "number") latestOnline = payload.online;
      if (typeof payload.games?.["tai-xiu"] === "number") taiXiu = payload.games["tai-xiu"];
    });

    try {
      await clientA.connect();
      await waitFor(() => latestOnline === 1);
      await clientB.connect();
      await waitFor(() => latestOnline === 2);
      clientA.join("tai-xiu-1");
      await waitFor(() => taiXiu === 1);
      assert.equal(gateway.lobbyStats().online, 2);
      assert.equal(gateway.lobbyStats().games["tai-xiu"], 1);
      assert.equal(gateway.lobbyStats().games.slot, 0);
    } finally {
      clientA.disconnect();
      clientB.disconnect();
      await gateway.shutdown();
    }
  });
});
