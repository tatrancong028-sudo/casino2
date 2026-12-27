import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { resetXocDiaGameConfig } from "@casino/backoffice";
import { register } from "@casino/account";
import {
  closeXocDiaPublisher,
  createXocDiaTable,
  resetXocDiaTables,
  startXocDiaBetting
} from "@casino/game-workers";
import { createPool, type DbPool } from "@casino/shared";
import WebSocket from "ws";
import { createWsGateway } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function listenPort(gateway: ReturnType<typeof createWsGateway>) {
  const address = gateway.httpServer.address();
  if (!address || typeof address === "string") throw new Error("gateway address missing");
  return address.port;
}

function waitForOpen(socket: WebSocket) {
  return new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", (error) => reject(error));
  });
}

function waitForType(socket: WebSocket, type: string) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type}`)), 2000);
    const onMessage = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(String(data)) as Record<string, unknown>;
      if (parsed.type === type) {
        clearTimeout(timer);
        socket.off("message", onMessage);
        resolve(parsed);
      }
    };
    socket.on("message", onMessage);
  });
}

describe("XD-T04 Xóc Đĩa betting WebSocket", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  beforeEach(() => {
    resetXocDiaTables();
    resetXocDiaGameConfig();
  });

  after(async () => {
    resetXocDiaTables();
    resetXocDiaGameConfig();
    await closeXocDiaPublisher();
    await pool.end();
  });

  test("accepts a WS bet and publishes only the public snapshot", async () => {
    const username = `xdws${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const session = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    const tableId = `ws-${randomUUID().slice(0, 8)}`;
    createXocDiaTable({ tableId, serverSeed: "77".repeat(32), clientSeed: "ws" });
    await startXocDiaBetting(tableId);

    const gateway = createWsGateway({ pool });
    await gateway.listen(0, "127.0.0.1");
    const socket = new WebSocket(
      `ws://127.0.0.1:${listenPort(gateway)}/?token=${encodeURIComponent(session.accessToken)}`
    );
    try {
      await waitForOpen(socket);
      const accepted = waitForType(socket, "xoc-dia.bet.accepted");
      socket.send(
        JSON.stringify({
          type: "xoc-dia.bet",
          tableId,
          door: "THREE_WHITE",
          amount: 20,
          idempotencyKey: `ws:${username}:1`
        })
      );
      const body = await accepted;
      const snapshot = body.snapshot as { coins: unknown; doorTotals: { THREE_WHITE: number } };
      assert.equal(snapshot.coins, null);
      assert.equal(snapshot.doorTotals.THREE_WHITE, 20);
      assert.equal(JSON.stringify(body).includes("77".repeat(32)), false);
      assert.equal(JSON.stringify(body).includes("committedCoins"), false);
    } finally {
      socket.close();
      await gateway.shutdown();
    }
  });
});
