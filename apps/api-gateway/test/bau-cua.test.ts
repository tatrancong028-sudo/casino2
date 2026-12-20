import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool } from "@casino/shared";
import { BauCuaTableRegistry } from "@casino/game-workers";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";

const pool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);
const registry = new BauCuaTableRegistry({ pool });
const server = createApiServer(pool, { bauCua: registry });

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

async function get(path: string, token?: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
}

describe("BCU-T04 Bầu Cua HTTP bets", () => {
  before(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("server address missing");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await pool.end();
  });

  test("HTTP accepts several mascot spots and returns a public board", async () => {
    const tableId = `http-bcu-${randomUUID().slice(0, 8)}`;
    registry.open(tableId);
    const username = `httpb${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const registered = await post("/auth/register", {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    assert.equal(registered.status, 201);
    const token = registered.body.accessToken as string;

    const placed = await post(
      `/games/bau-cua/tables/${tableId}/bets`,
      {
        idempotencyKey: `http-${username}`,
        spots: [
          { face: "CUA", amount: 80 },
          { face: "GA", amount: 40 }
        ]
      },
      token
    );
    assert.equal(placed.status, 200);
    assert.deepEqual(placed.body.spots, [0, 80, 0, 0, 40, 0]);
    assert.equal(placed.body.wallet.available, "880");
    assert.equal(placed.body.board.outcome, null);
    const raw = JSON.stringify(placed.body);
    assert.equal(raw.includes('"dice"'), false);
    assert.equal(raw.includes('"multiplier"'), false);

    const board = await get(`/games/bau-cua/tables/${tableId}`, token);
    assert.equal(board.status, 200);
    assert.deepEqual(board.body.spots, [0, 80, 0, 0, 40, 0]);
    assert.equal(board.body.outcome, null);
    assert.equal(JSON.stringify(board.body).includes('"dice"'), false);
  });
});
