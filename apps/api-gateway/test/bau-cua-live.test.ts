import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  closeBauCuaLiveTables,
  startBauCuaLiveTables,
  tableChannel
} from "@casino/game-workers";
import { createPool } from "@casino/shared";
import { createClient, type RedisClientType } from "redis";
import WebSocket from "ws";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";
process.env.REDIS_URL ??= "redis://localhost:6379";

const pool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

async function post(baseUrl: string, path: string, body: unknown, token?: string) {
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

async function get(baseUrl: string, path: string, token?: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
}

async function waitForHealth(url: string, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${url}`);
}

function waitForLine(child: ChildProcess, pattern: RegExp, timeoutMs = 8_000) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`timed out waiting for ${pattern}`));
    }, timeoutMs);
    const onData = (chunk: Buffer | string) => {
      if (pattern.test(String(chunk))) {
        clearTimeout(timer);
        child.stdout?.off("data", onData);
        child.stderr?.off("data", onData);
        resolve();
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`process exited before ready (${String(code)})`));
    });
  });
}

async function stopChild(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode) return;
  child.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 3_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

describe("BCU-T04 default API start path", () => {
  const server = createApiServer(pool);
  let baseUrl = "";
  let subscriber: RedisClientType;

  before(async () => {
    subscriber = createClient({ url: process.env.REDIS_URL }) as RedisClientType;
    await subscriber.connect();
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
    await closeBauCuaLiveTables();
    if (subscriber.isOpen) await subscriber.quit();
  });

  test("default API opens the table, accepts a multi-spot bet, and broadcasts totals", async () => {
    const tableId = unique("live-api-");
    const username = unique("livea");
    const registered = await post(baseUrl, "/auth/register", {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    assert.equal(registered.status, 201);
    const token = registered.body.accessToken as string;

    const missingBoard = await get(baseUrl, `/games/bau-cua/tables/${tableId}`, token);
    assert.equal(missingBoard.status, 200, JSON.stringify(missingBoard.body));
    assert.notEqual(missingBoard.body.error, "TABLE_NOT_FOUND");
    assert.deepEqual(missingBoard.body.spots, [0, 0, 0, 0, 0, 0]);
    assert.equal(missingBoard.body.outcome, null);
    assert.equal(JSON.stringify(missingBoard.body).includes('"dice"'), false);

    const received: Array<{ payload?: { type?: string; spots?: number[] } }> = [];
    await subscriber.subscribe(tableChannel(tableId), (raw) => {
      received.push(JSON.parse(raw) as { payload?: { type?: string; spots?: number[] } });
    });

    const placed = await post(
      baseUrl,
      `/games/bau-cua/tables/${tableId}/bets`,
      {
        idempotencyKey: `live-api-${username}`,
        spots: [
          { face: "BAU", amount: 20 },
          { face: "CUA", amount: 30 },
          { face: "TOM", amount: 10 }
        ]
      },
      token
    );
    assert.equal(placed.status, 200, JSON.stringify(placed.body));
    assert.notEqual(placed.body.error, "TABLE_NOT_FOUND");
    assert.deepEqual(placed.body.spots, [20, 30, 10, 0, 0, 0]);
    assert.equal(placed.body.board.outcome, null);

    const deadline = Date.now() + 2000;
    while (received.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(received.length, 1, "default API bet must publish six-spot totals");
    assert.equal(received[0]?.payload?.type, "bau-cua.spots");
    assert.deepEqual(received[0]?.payload?.spots, [20, 30, 10, 0, 0, 0]);
    assert.equal(JSON.stringify(received[0]).includes('"dice"'), false);

    await subscriber.unsubscribe(tableChannel(tableId));
  });
});

describe("BCU-T04 API and WS processes share live table state", () => {
  test("separate api-gateway and ws-gateway processes share board, bets, rebet, and totals", async () => {
    const apiPort = 18080;
    const wsPort = 18081;
    const env = {
      ...process.env,
      API_PORT: String(apiPort),
      WS_PORT: String(wsPort),
      DATABASE_URL:
        process.env.DIRECT_DATABASE_URL ??
        process.env.DATABASE_URL ??
        "postgres://casino:casino@localhost:5432/casino",
      DIRECT_DATABASE_URL:
        process.env.DIRECT_DATABASE_URL ??
        process.env.DATABASE_URL ??
        "postgres://casino:casino@localhost:5432/casino",
      REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
      JWT_SECRET: process.env.JWT_SECRET ?? "dev-only-change-me-use-32-chars-min",
      NEW_USER_GRANT_XU: process.env.NEW_USER_GRANT_XU ?? "1000"
    };

    const api = spawn(process.execPath, ["apps/api-gateway/dist/server.js"], {
      cwd: repoRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const ws = spawn(process.execPath, ["apps/ws-gateway/dist/server.js"], {
      cwd: repoRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });

    const tables = await startBauCuaLiveTables({ pool });

    try {
      await Promise.all([
        waitForLine(api, /api-gateway listening/),
        waitForLine(ws, /ws-gateway listening/)
      ]);
      await waitForHealth(`http://127.0.0.1:${apiPort}/health`);
      await waitForHealth(`http://127.0.0.1:${wsPort}/health`);

      const apiBase = `http://127.0.0.1:${apiPort}`;
      const tableId = unique("live-x-");
      const bettorName = unique("liveb");
      const watcherName = unique("livew");
      const bettor = await post(apiBase, "/auth/register", {
        username: bettorName,
        email: `${bettorName}@example.test`,
        password: "password1"
      });
      const watcher = await post(apiBase, "/auth/register", {
        username: watcherName,
        email: `${watcherName}@example.test`,
        password: "password1"
      });
      assert.equal(bettor.status, 201);
      assert.equal(watcher.status, 201);
      const bettorToken = bettor.body.accessToken as string;
      const watcherToken = watcher.body.accessToken as string;

      const board = await get(apiBase, `/games/bau-cua/tables/${tableId}`, bettorToken);
      assert.equal(board.status, 200, JSON.stringify(board.body));
      assert.equal(board.body.outcome, null);

      const watcherSocket = new WebSocket(
        `ws://127.0.0.1:${wsPort}/?token=${encodeURIComponent(watcherToken)}`
      );
      const bettorSocket = new WebSocket(
        `ws://127.0.0.1:${wsPort}/?token=${encodeURIComponent(bettorToken)}`
      );
      const inbox: Record<string, unknown>[] = [];
      const waiters: Array<{
        predicate: (body: Record<string, unknown>) => boolean;
        resolve: (body: Record<string, unknown>) => void;
      }> = [];
      const collect = (socket: WebSocket) => {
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
      };
      collect(watcherSocket);
      collect(bettorSocket);
      await Promise.all([
        new Promise<void>((resolve, reject) => {
          watcherSocket.once("open", () => resolve());
          watcherSocket.once("error", reject);
        }),
        new Promise<void>((resolve, reject) => {
          bettorSocket.once("open", () => resolve());
          bettorSocket.once("error", reject);
        })
      ]);

      const waitFor = (predicate: (body: Record<string, unknown>) => boolean, timeoutMs = 3000) => {
        const existing = inbox.findIndex(predicate);
        if (existing >= 0) {
          const [body] = inbox.splice(existing, 1);
          return Promise.resolve(body as Record<string, unknown>);
        }
        return new Promise<Record<string, unknown>>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("timed out waiting for websocket payload")), timeoutMs);
          waiters.push({
            predicate,
            resolve: (body) => {
              clearTimeout(timer);
              resolve(body);
            }
          });
        });
      };

      await waitFor((body) => body.type === "connected");
      await waitFor((body) => body.type === "connected");
      watcherSocket.send(JSON.stringify({ type: "join", roomId: tableId }));
      await waitFor((body) => body.type === "joined" && body.roomId === tableId);

      bettorSocket.send(JSON.stringify({ type: "bau-cua.board", tableId }));
      const wsBoard = await waitFor((body) => body.type === "bau-cua.board" || body.type === "error");
      assert.equal(wsBoard.type, "bau-cua.board", JSON.stringify(wsBoard));
      assert.equal((wsBoard.board as { outcome: unknown }).outcome, null);

      const totalsPromise = waitFor((body) => {
        const payload = body.payload as { type?: string } | undefined;
        return body.type === "message" && payload?.type === "bau-cua.spots";
      });

      const placed = await post(
        apiBase,
        `/games/bau-cua/tables/${tableId}/bets`,
        {
          idempotencyKey: `live-x-${bettorName}`,
          spots: [
            { face: "CA", amount: 40 },
            { face: "GA", amount: 20 }
          ]
        },
        bettorToken
      );
      assert.equal(placed.status, 200, JSON.stringify(placed.body));
      assert.deepEqual(placed.body.spots, [0, 0, 0, 40, 20, 0]);

      const fanout = await totalsPromise;
      assert.deepEqual((fanout.payload as { spots: number[] }).spots, [0, 0, 0, 40, 20, 0]);
      assert.equal(JSON.stringify(fanout).includes('"dice"'), false);

      bettorSocket.send(JSON.stringify({ type: "bau-cua.board", tableId }));
      const shared = await waitFor((body) => body.type === "bau-cua.board" || body.type === "error");
      assert.equal(shared.type, "bau-cua.board", JSON.stringify(shared));
      assert.deepEqual((shared.board as { spots: number[] }).spots, [0, 0, 0, 40, 20, 0]);

      await tables.completeRound(tableId);

      const rebetted = await post(
        apiBase,
        `/games/bau-cua/tables/${tableId}/rebet`,
        { idempotencyKey: `live-x-rebet-${bettorName}` },
        bettorToken
      );
      assert.equal(rebetted.status, 200, JSON.stringify(rebetted.body));
      assert.deepEqual(rebetted.body.userSpots, [0, 0, 0, 40, 20, 0]);
      assert.equal(rebetted.body.board.outcome, null);

      watcherSocket.close();
      bettorSocket.close();
    } finally {
      await tables.close();
      await stopChild(api);
      await stopChild(ws);
    }
  });

  after(async () => {
    await pool.end();
  });
});
