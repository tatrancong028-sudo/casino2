import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool } from "@casino/shared";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";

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

describe("auth http api", () => {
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

  test("register, login, refresh, and logout", async () => {
    const username = `http${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const registered = await post("/auth/register", {
      username,
      email: `${username}@example.test`,
      password: "password1"
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.body.wallet.available, "1000");

    const loggedIn = await post("/auth/login", {
      identifier: `${username}@example.test`,
      password: "password1"
    });
    assert.equal(loggedIn.status, 200);

    const refreshed = await post("/auth/refresh", { refreshToken: loggedIn.body.refreshToken });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.body.accessToken);

    const loggedOut = await post(
      "/auth/logout",
      { refreshToken: refreshed.body.refreshToken },
      refreshed.body.accessToken
    );
    assert.equal(loggedOut.status, 200);
    assert.equal(loggedOut.body.revoked, true);
  });

  test("registers with email only or phone only", async () => {
    const email = `http${randomUUID().replace(/-/g, "").slice(0, 10)}@example.test`;
    const byEmail = await post("/auth/register", { email, password: "password1" });
    assert.equal(byEmail.status, 201);
    assert.equal(byEmail.body.wallet.available, "1000");
    assert.equal(byEmail.body.user.email, email);

    const phone = `06${Math.floor(10000000 + Math.random() * 89999999)}`;
    const byPhone = await post("/auth/register", { phone, password: "password1" });
    assert.equal(byPhone.status, 201);
    assert.equal(byPhone.body.wallet.available, "1000");
    assert.equal(byPhone.body.user.phone, phone);
  });

  test("lotto ticket API requires auth", async () => {
    const denied = await post("/lotto/tickets", { lines: [] });
    assert.equal(denied.status, 401);
  });

  test("browser preflight can call the ticket API", async () => {
    const response = await fetch(`${baseUrl}/lotto/tickets`, { method: "OPTIONS" });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
  });
});
