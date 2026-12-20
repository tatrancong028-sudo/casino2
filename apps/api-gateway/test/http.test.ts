import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool } from "@casino/shared";
import { closeAccountRedis, peekDevOtp, resetOAuthFetch, setOAuthFetch } from "@casino/account";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.OTP_SENDER ??= "dev";
process.env.NODE_ENV = "test";
process.env.OAUTH_STUB_ENABLED = "false";
process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id.test";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret.test";
process.env.FACEBOOK_APP_ID = "facebook-app-id.test";
process.env.FACEBOOK_APP_SECRET = "facebook-app-secret.test";
process.env.RATE_LIMIT_IP ??= "10000";
process.env.RATE_LIMIT_USER ??= "10000";
process.env.RATE_LIMIT_FINGERPRINT ??= "10000";
process.env.AUTH_RATE_LIMIT_IP ??= "10000";
process.env.AUTH_RATE_LIMIT_USER ??= "10000";
process.env.AUTH_RATE_LIMIT_FINGERPRINT ??= "10000";

const pool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);
const server = createApiServer(pool);

let baseUrl = "";

function fingerprint() {
  return `fp-http-${randomUUID()}`;
}

async function post(
  path: string,
  body: unknown,
  token?: string,
  device = fingerprint(),
  extraHeaders: Record<string, string> = {}
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-device-fingerprint": device,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

async function get(path: string, token?: string, device = fingerprint()) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: {
      "x-device-fingerprint": device,
      ...(token ? { authorization: `Bearer ${token}` } : {})
    }
  });
  return { status: response.status, body: await response.json() };
}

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
  await closeAccountRedis();
});

describe("auth http api", () => {
  test("register, login, refresh, and logout", async () => {
    const username = `http${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const device = fingerprint();
    const registered = await post(
      "/auth/register",
      {
        username,
        email: `${username}@example.test`,
        password: "password1"
      },
      undefined,
      device
    );
    assert.equal(registered.status, 201);
    assert.equal(registered.body.wallet.available, "1000");
    assert.equal(registered.body.device.trusted, false);

    const loggedIn = await post(
      "/auth/login",
      {
        identifier: `${username}@example.test`,
        password: "password1"
      },
      undefined,
      device
    );
    assert.equal(loggedIn.status, 200);
    assert.ok(loggedIn.body.accessToken);

    const refreshed = await post("/auth/refresh", { refreshToken: loggedIn.body.refreshToken });
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.body.accessToken);
    assert.equal(refreshed.body.user.id, registered.body.user.id);
    assert.equal(refreshed.body.wallet.available, "1000");

    const devices = await get("/auth/devices", refreshed.body.accessToken, device);
    assert.equal(devices.status, 200);
    assert.ok(Array.isArray(devices.body.devices));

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

  test("oauth Google login, JWT issue, and invalid token rejection", async () => {
    const subject = `oa${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const token = `google-http-${subject}`;
    setOAuthFetch(async (input) => {
      const href =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(href);
      if (url.searchParams.get("id_token") === token) {
        return new Response(
          JSON.stringify({
            aud: "google-client-id.test",
            iss: "https://accounts.google.com",
            sub: subject,
            email: `${subject}@example.test`,
            exp: Math.floor(Date.now() / 1000) + 3600
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: "invalid_token" }), { status: 400 });
    });
    try {
      const created = await post("/auth/oauth", { provider: "google", token });
      assert.equal(created.status, 200);
      assert.ok(created.body.accessToken);
      assert.equal(created.body.wallet.available, "1000");

      const rejected = await post("/auth/oauth", { provider: "google", token: "invalid" });
      assert.equal(rejected.status, 401);
      assert.equal(rejected.body.error, "INVALID_OAUTH_TOKEN");
    } finally {
      resetOAuthFetch();
    }
  });

  test("oauth returns not-configured when Facebook credentials are missing", async () => {
    const previousId = process.env.FACEBOOK_APP_ID;
    const previousSecret = process.env.FACEBOOK_APP_SECRET;
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;
    try {
      const missing = await post("/auth/oauth", { provider: "facebook", token: "anything" });
      assert.equal(missing.status, 503);
      assert.equal(missing.body.error, "OAUTH_PROVIDER_NOT_CONFIGURED");
    } finally {
      process.env.FACEBOOK_APP_ID = previousId;
      process.env.FACEBOOK_APP_SECRET = previousSecret;
    }
  });

  test("2FA login requires otp before issuing a session", async () => {
    const username = `tfa${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const device = fingerprint();
    const registered = await post(
      "/auth/register",
      { username, email: `${username}@example.test`, password: "password1" },
      undefined,
      device
    );
    const enable = await post("/auth/2fa/enable", {}, registered.body.accessToken, device);
    assert.equal(enable.status, 200);
    const enableCode = peekDevOtp(enable.body.challengeId);
    assert.ok(enableCode);
    const confirmed = await post(
      "/auth/2fa/enable/confirm",
      { challengeId: enable.body.challengeId, code: enableCode },
      registered.body.accessToken,
      device
    );
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.twoFactorEnabled, true);

    const challenged = await post(
      "/auth/login",
      { identifier: username, password: "password1" },
      undefined,
      device
    );
    assert.equal(challenged.status, 200);
    assert.equal(challenged.body.requiresTwoFactor, true);
    assert.equal(challenged.body.accessToken, undefined);

    const devices = await get("/auth/devices", registered.body.accessToken, device);
    assert.equal(devices.status, 200);

    const code = peekDevOtp(challenged.body.challengeId);
    assert.ok(code);
    const verified = await post(
      "/auth/otp/verify",
      { challengeId: challenged.body.challengeId, code },
      undefined,
      device
    );
    assert.equal(verified.status, 200);
    assert.ok(verified.body.accessToken);
  });

  test("oauth providers list and CORS preflight", async () => {
    const listed = await get("/auth/oauth/providers");
    assert.equal(listed.status, 200);
    const names = listed.body.providers.map((provider: { name: string }) => provider.name);
    assert.deepEqual(names, ["google", "facebook"]);

    const preflight = await fetch(`${baseUrl}/auth/login`, {
      method: "OPTIONS",
      headers: {
        origin: "http://127.0.0.1:4173",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,authorization,x-device-fingerprint"
      }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "http://127.0.0.1:4173");
  });
});

describe("CORE-T08 redis sliding window", () => {
  test("limits requests by IP, user, and device fingerprint", async () => {
    const previous = {
      AUTH_RATE_LIMIT_IP: process.env.AUTH_RATE_LIMIT_IP,
      AUTH_RATE_LIMIT_USER: process.env.AUTH_RATE_LIMIT_USER,
      AUTH_RATE_LIMIT_FINGERPRINT: process.env.AUTH_RATE_LIMIT_FINGERPRINT,
      RATE_LIMIT_WINDOW_MS: process.env.RATE_LIMIT_WINDOW_MS
    };
    process.env.AUTH_RATE_LIMIT_IP = "3";
    process.env.AUTH_RATE_LIMIT_USER = "10000";
    process.env.AUTH_RATE_LIMIT_FINGERPRINT = "10000";
    process.env.RATE_LIMIT_WINDOW_MS = "60000";

    const limitedPool = createPool(
      process.env.DIRECT_DATABASE_URL ??
        process.env.DATABASE_URL ??
        "postgres://casino:casino@localhost:5432/casino"
    );
    const limitedServer = createApiServer(limitedPool);
    await new Promise<void>((resolve) => {
      limitedServer.listen(0, "127.0.0.1", () => resolve());
    });
    const address = limitedServer.address();
    if (!address || typeof address === "string") throw new Error("server address missing");
    const url = `http://127.0.0.1:${address.port}`;

    async function loginAttempt(ip: string, device: string) {
      const response = await fetch(`${url}/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
          "x-device-fingerprint": device
        },
        body: JSON.stringify({ identifier: "nobodyxx", password: "password1" })
      });
      return { status: response.status, body: (await response.json()) as { scope?: string } };
    }

    try {
      const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
      let last = { status: 0, body: { scope: "" } };
      for (let i = 0; i < 4; i += 1) {
        last = await loginAttempt(ip, `${fingerprint()}-${i}`);
      }
      assert.equal(last.status, 429);
      assert.equal(last.body.scope, "ip");

      process.env.AUTH_RATE_LIMIT_IP = "10000";
      process.env.AUTH_RATE_LIMIT_FINGERPRINT = "3";
      const fp = fingerprint();
      for (let i = 0; i < 4; i += 1) {
        last = await loginAttempt(`198.51.100.${i + 10}`, fp);
      }
      assert.equal(last.status, 429);
      assert.equal(last.body.scope, "fingerprint");

      process.env.AUTH_RATE_LIMIT_FINGERPRINT = "10000";
      process.env.AUTH_RATE_LIMIT_USER = "3";
      const username = `rl${randomUUID().replace(/-/g, "").slice(0, 10)}`;
      const device = fingerprint();
      const registered = await fetch(`${url}/auth/register`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "192.0.2.10",
          "x-device-fingerprint": device
        },
        body: JSON.stringify({ username, password: "password1" })
      });
      const registeredBody = (await registered.json()) as { accessToken: string };
      let userStatus = 0;
      let userScope = "";
      for (let i = 0; i < 4; i += 1) {
        const response = await fetch(`${url}/auth/devices`, {
          headers: {
            authorization: `Bearer ${registeredBody.accessToken}`,
            "x-forwarded-for": `192.0.2.${20 + i}`,
            "x-device-fingerprint": `${device}-${i}`
          }
        });
        userStatus = response.status;
        const payload = (await response.json()) as { scope?: string };
        userScope = payload.scope ?? "";
      }
      assert.equal(userStatus, 429);
      assert.equal(userScope, "user");
    } finally {
      await new Promise<void>((resolve, reject) => {
        limitedServer.close((error) => (error ? reject(error) : resolve()));
      });
      await limitedPool.end();
      process.env.AUTH_RATE_LIMIT_IP = previous.AUTH_RATE_LIMIT_IP;
      process.env.AUTH_RATE_LIMIT_USER = previous.AUTH_RATE_LIMIT_USER;
      process.env.AUTH_RATE_LIMIT_FINGERPRINT = previous.AUTH_RATE_LIMIT_FINGERPRINT;
      process.env.RATE_LIMIT_WINDOW_MS = previous.RATE_LIMIT_WINDOW_MS;
    }
  });
});
