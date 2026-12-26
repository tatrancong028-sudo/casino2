import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createAuthClient } from "../src/api.js";
import { resolveRoute } from "../src/router.js";
import { readSession, writeSession } from "../src/session.js";
import { memoryStore } from "../src/storage.js";
import type { AuthSession } from "../src/types.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function sampleSession(accessToken: string, refreshToken: string): AuthSession {
  return {
    accessToken,
    refreshToken,
    tokenType: "Bearer",
    expiresIn: 900,
    expiresAt: Date.now() + 900_000,
    user: {
      id: "user-1",
      username: "player1",
      email: null,
      phone: "0901234567",
      displayName: "player1"
    },
    wallet: { available: "1000", locked: "0" }
  };
}

describe("CORE-T10 auth client", () => {
  test("stores JWT after login and attaches it to API calls", async () => {
    const store = memoryStore();
    const calls: Array<{ path: string; authorization?: string; fingerprint?: string }> = [];
    const client = createAuthClient({
      store,
      fetchImpl: async (input, init) => {
        const path = String(input);
        const headers = new Headers(init?.headers);
        calls.push({
          path,
          authorization: headers.get("authorization") ?? undefined,
          fingerprint: headers.get("x-device-fingerprint") ?? undefined
        });
        if (path === "/auth/login") {
          return jsonResponse(200, sampleSession("access-1", "refresh-1"));
        }
        if (path === "/auth/devices") {
          return jsonResponse(200, { devices: [{ id: "d1" }] });
        }
        return jsonResponse(404, { error: "NOT_FOUND" });
      }
    });

    const outcome = await client.login("0901234567", "password1");
    assert.equal("accessToken" in outcome, true);
    assert.equal(readSession(store)?.accessToken, "access-1");

    await client.devices();
    const devicesCall = calls.find((call) => call.path === "/auth/devices");
    assert.equal(devicesCall?.authorization, "Bearer access-1");
    assert.ok(devicesCall?.fingerprint && devicesCall.fingerprint.length >= 8);
  });

  test("does not store a session when login returns a 2FA challenge", async () => {
    const store = memoryStore();
    const client = createAuthClient({
      store,
      fetchImpl: async () =>
        jsonResponse(200, {
          requiresTwoFactor: true,
          challengeId: "chal-1",
          destination: "09****321"
        })
    });

    const outcome = await client.login("player1", "password1");
    assert.equal("requiresTwoFactor" in outcome && outcome.requiresTwoFactor, true);
    assert.equal(readSession(store), null);
  });

  test("refreshes an expired access token and retries the original call once", async () => {
    const store = memoryStore();
    writeSession(store, sampleSession("expired-access", "refresh-1"));
    let deviceCalls = 0;
    let refreshCalls = 0;
    const client = createAuthClient({
      store,
      fetchImpl: async (input, init) => {
        const path = String(input);
        const headers = new Headers(init?.headers);
        if (path === "/auth/devices") {
          deviceCalls += 1;
          if (headers.get("authorization") === "Bearer expired-access") {
            return jsonResponse(401, { error: "UNAUTHORIZED", message: "Access token is invalid" });
          }
          assert.equal(headers.get("authorization"), "Bearer fresh-access");
          return jsonResponse(200, { devices: [] });
        }
        if (path === "/auth/refresh") {
          refreshCalls += 1;
          return jsonResponse(200, sampleSession("fresh-access", "refresh-2"));
        }
        return jsonResponse(404, { error: "NOT_FOUND" });
      }
    });

    const result = await client.devices();
    assert.deepEqual(result.devices, []);
    assert.equal(deviceCalls, 2);
    assert.equal(refreshCalls, 1);
    assert.equal(readSession(store)?.accessToken, "fresh-access");
    assert.equal(readSession(store)?.refreshToken, "refresh-2");
  });

  test("retries only once after refresh", async () => {
    const store = memoryStore();
    writeSession(store, sampleSession("expired-access", "refresh-1"));
    let deviceCalls = 0;
    const client = createAuthClient({
      store,
      fetchImpl: async (input) => {
        const path = String(input);
        if (path === "/auth/refresh") {
          return jsonResponse(200, sampleSession("fresh-access", "refresh-2"));
        }
        if (path === "/auth/devices") {
          deviceCalls += 1;
          return jsonResponse(401, { error: "UNAUTHORIZED" });
        }
        return jsonResponse(404, { error: "NOT_FOUND" });
      }
    });

    await assert.rejects(() => client.devices(), /UNAUTHORIZED|Request failed|Access token/);
    assert.equal(deviceCalls, 2);
  });

  test("keeps markup in a stored display name as the same text", () => {
    const store = memoryStore();
    const displayName = `<img src=x onerror=alert(1)>`;
    const session = sampleSession("access-xss", "refresh-xss");
    session.user.displayName = displayName;
    session.user.email = `ann"lee@example.test`;
    writeSession(store, session);
    const stored = readSession(store);
    assert.equal(stored?.user.displayName, displayName);
    assert.equal(stored?.user.email, `ann"lee@example.test`);
    assert.equal(typeof stored?.user.displayName, "string");
  });

  test("private routes redirect to login when there is no session", () => {
    const store = memoryStore();
    const blocked = resolveRoute("/sanh", "", store);
    assert.equal(blocked.redirect, "/login?next=%2Fsanh");

    writeSession(store, sampleSession("access-1", "refresh-1"));
    const allowed = resolveRoute("/sanh", "", store);
    assert.equal(allowed.redirect, undefined);
    assert.equal(allowed.path, "/sanh");
  });
});
