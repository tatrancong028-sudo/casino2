import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { register } from "@casino/account";
import { createPool, WS_EVENTS, type DbPool } from "@casino/shared";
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
    await delay(15);
  }
}

describe("ws sdk gateway integration", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
  });

  test("connects with the shared envelope, joins a room, and answers heartbeat", async () => {
    const gateway = createWsGateway({ pool, heartbeatTimeoutMs: 10_000 });
    await gateway.listen(0, "127.0.0.1");
    const port = listenPort(gateway);
    const username = unique("sdk");
    const session = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });

    const client = createWsClient({
      url: `ws://127.0.0.1:${port}/`,
      token: session.accessToken,
      heartbeatIntervalMs: 0
    });

    const seen: string[] = [];
    client.on("*", (message) => {
      seen.push(message.event);
    });

    try {
      await client.connect();
      await waitFor(() => seen.includes(WS_EVENTS.CONNECTED));
      const roomId = unique("table");
      client.join(roomId);
      await waitFor(() => seen.includes(WS_EVENTS.JOINED));

      const beats: string[] = [];
      client.on("heartbeat", (message) => {
        beats.push((message.payload as { type: string }).type);
      });
      client.ping();
      await waitFor(() => beats.includes("pong"));

      assert.equal(client.readyState, "open");
      assert.equal(client.pendingCount, 0);
      assert.ok(seen.includes(WS_EVENTS.CONNECTED));
      assert.ok(seen.includes(WS_EVENTS.JOINED));
    } finally {
      client.disconnect();
      await gateway.shutdown();
    }
  });
});
