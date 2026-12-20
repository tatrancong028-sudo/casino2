import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { resetXocDiaGameConfig, setXocDiaGameConfig } from "@casino/backoffice";
import {
  closeXocDiaPublisher,
  createXocDiaTable,
  resetXocDiaTables,
  startXocDiaBetting
} from "@casino/game-workers";
import { createPool } from "@casino/shared";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";

const pool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);
const server = createApiServer(pool);

let baseUrl = "";

async function post(path: string, body: unknown, token?: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

async function get(path: string) {
  const response = await fetch(`${baseUrl}${path}`);
  const raw = await response.text();
  return { status: response.status, body: JSON.parse(raw) as Record<string, unknown>, raw };
}

describe("XD-T04 Xóc Đĩa betting HTTP API", () => {
  before(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("server address missing");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    resetXocDiaTables();
    resetXocDiaGameConfig();
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    resetXocDiaTables();
    resetXocDiaGameConfig();
    await closeXocDiaPublisher();
    await pool.end();
  });

  test("places a door bet, hides coins, and enforces the personal cap", async () => {
    const username = `xdhttp${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const registered = await post("/auth/register", {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    assert.equal(registered.status, 201);
    const token = registered.body.accessToken as string;
    const tableId = `http-${randomUUID().slice(0, 8)}`;
    createXocDiaTable({ tableId, serverSeed: "66".repeat(32), clientSeed: "http" });
    await startXocDiaBetting(tableId);

    const placed = await post(
      `/xoc-dia/tables/${tableId}/bets`,
      { door: "EVEN", amount: 20, idempotencyKey: `http:${username}:1` },
      token
    );
    assert.equal(placed.status, 200);
    assert.equal(placed.body.accepted.door, "EVEN");
    assert.equal(placed.body.snapshot.coins, null);
    assert.equal(JSON.stringify(placed.body).includes("66".repeat(32)), false);

    const snapshot = await get(`/xoc-dia/tables/${tableId}`);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.body.coins, null);
    assert.equal(snapshot.body.doorTotals.EVEN, 20);
    assert.equal(snapshot.raw.includes("serverSeed\""), false);

    setXocDiaGameConfig({ userMaxEvenOdd: 20 });
    const capped = await post(
      `/xoc-dia/tables/${tableId}/bets`,
      { door: "EVEN", amount: 10 },
      token
    );
    assert.equal(capped.status, 400);
    assert.equal(capped.body.error, "USER_LIMIT");
  });
});
