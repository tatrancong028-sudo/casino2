import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool } from "@casino/shared";
import { closeAccountRedis, peekDevOtp, resetOAuthFetch, setOAuthFetch } from "@casino/account";
import { createApiServer } from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.OTP_SENDER ??= "dev";
process.env.OTP_MAX_ATTEMPTS ??= "5";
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

type JsonBody = Record<string, unknown> & {
  error?: string;
  accessToken?: string;
  refreshToken?: string;
  requiresTwoFactor?: boolean;
  challengeId?: string;
  user?: {
    id: string;
    username: string;
    email: string | null;
    phone: string | null;
    displayName: string;
  };
  wallet?: { available: string; locked: string };
  providers?: Array<{ name: string }>;
  scope?: string;
  devices?: unknown[];
};

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

function fingerprint(label = "sec") {
  return `fp-${label}-${randomUUID()}`;
}

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

async function post(
  path: string,
  body: unknown,
  token?: string,
  device = fingerprint(),
  extraHeaders: Record<string, string> = {},
  origin = baseUrl
) {
  const response = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-device-fingerprint": device,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
  return {
    status: response.status,
    contentType: response.headers.get("content-type") ?? "",
    body: (await response.json()) as JsonBody
  };
}

async function get(
  path: string,
  token?: string,
  device = fingerprint(),
  extraHeaders: Record<string, string> = {},
  origin = baseUrl
) {
  const response = await fetch(`${origin}${path}`, {
    headers: {
      "x-device-fingerprint": device,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extraHeaders
    }
  });
  return { status: response.status, body: (await response.json()) as JsonBody };
}

function restoreEnv(previous: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function mockOAuthHttp(handlers: {
  google?: Record<string, { status?: number; body: Record<string, unknown> }>;
  facebookDebug?: Record<string, { status?: number; body: Record<string, unknown> }>;
  facebookMe?: Record<string, { status?: number; body: Record<string, unknown> }>;
}) {
  setOAuthFetch(async (input) => {
    const url = requestUrl(input);
    if (url.hostname.includes("googleapis.com") || url.pathname.includes("tokeninfo")) {
      const token = url.searchParams.get("id_token") ?? "";
      const hit = handlers.google?.[token];
      if (!hit) return new Response(JSON.stringify({ error: "invalid_token" }), { status: 400 });
      return new Response(JSON.stringify(hit.body), { status: hit.status ?? 200 });
    }
    if (url.pathname.endsWith("/debug_token")) {
      const token = url.searchParams.get("input_token") ?? "";
      const hit = handlers.facebookDebug?.[token];
      if (!hit) return new Response(JSON.stringify({ data: { is_valid: false } }), { status: 200 });
      return new Response(JSON.stringify(hit.body), { status: hit.status ?? 200 });
    }
    if (url.pathname.endsWith("/me")) {
      const token = url.searchParams.get("access_token") ?? "";
      const hit = handlers.facebookMe?.[token];
      if (!hit) return new Response(JSON.stringify({ error: "invalid" }), { status: 400 });
      return new Response(JSON.stringify(hit.body), { status: hit.status ?? 200 });
    }
    return new Response("not mocked", { status: 500 });
  });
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
  resetOAuthFetch();
});

describe("CORE-T12 defensive login API regressions", () => {
  test("rejects a refresh token that was already rotated", async () => {
    const username = unique("rot");
    const device = fingerprint("rot");
    const registered = await post(
      "/auth/register",
      { username, email: `${username}@example.test`, password: "password1" },
      undefined,
      device
    );
    assert.equal(registered.status, 201);
    assert.ok(registered.body.refreshToken);

    const rotated = await post("/auth/refresh", { refreshToken: registered.body.refreshToken });
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.refreshToken);
    assert.notEqual(rotated.body.refreshToken, registered.body.refreshToken);

    const replayed = await post("/auth/refresh", { refreshToken: registered.body.refreshToken });
    assert.equal(replayed.status, 401);
    assert.equal(replayed.body.error, "INVALID_REFRESH");
    assert.equal(replayed.body.accessToken, undefined);

    const stillValid = await post("/auth/refresh", { refreshToken: rotated.body.refreshToken });
    assert.equal(stillValid.status, 200);
    assert.ok(stillValid.body.accessToken);
  });

  test("ends the previous session when a second login uses a new device", async () => {
    const username = unique("kick");
    const firstDevice = fingerprint("device-a");
    const secondDevice = fingerprint("device-b");
    const registered = await post(
      "/auth/register",
      { username, password: "password1" },
      undefined,
      firstDevice
    );
    assert.equal(registered.status, 201);
    assert.ok(registered.body.accessToken);
    assert.ok(registered.body.refreshToken);

    const firstSession = await get("/auth/devices", registered.body.accessToken, firstDevice);
    assert.equal(firstSession.status, 200);

    const second = await post(
      "/auth/login",
      { identifier: username, password: "password1" },
      undefined,
      secondDevice
    );
    assert.equal(second.status, 200);
    assert.ok(second.body.accessToken);
    assert.ok(second.body.refreshToken);

    const oldAccess = await get("/auth/devices", registered.body.accessToken, firstDevice);
    assert.equal(oldAccess.status, 401);
    assert.equal(oldAccess.body.error, "SESSION_REVOKED");

    const oldRefresh = await post("/auth/refresh", { refreshToken: registered.body.refreshToken });
    assert.equal(oldRefresh.status, 401);
    assert.equal(oldRefresh.body.error, "INVALID_REFRESH");

    const current = await get("/auth/devices", second.body.accessToken, secondDevice);
    assert.equal(current.status, 200);
    assert.ok(Array.isArray(current.body.devices));

    const openSessions = await pool.query(
      `SELECT COUNT(*)::int AS n
       FROM casino.sessions s
       JOIN casino.users u ON u.id = s.user_id
       WHERE u.username = $1 AND s.revoked_at IS NULL`,
      [username]
    );
    assert.equal(openSessions.rows[0].n, 1);
  });

  test("rejects requests over the configured rate limit", async () => {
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
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;

    try {
      let last = { status: 0, body: {} as JsonBody };
      for (let i = 0; i < 3; i += 1) {
        last = await post(
          "/auth/login",
          { identifier: "nobodyxx", password: "password1" },
          undefined,
          fingerprint(`rl-ip-${i}`),
          { "x-forwarded-for": ip },
          url
        );
        assert.notEqual(last.status, 429);
      }
      last = await post(
        "/auth/login",
        { identifier: "nobodyxx", password: "password1" },
        undefined,
        fingerprint("rl-ip-over"),
        { "x-forwarded-for": ip },
        url
      );
      assert.equal(last.status, 429);
      assert.equal(last.body.error, "RATE_LIMITED");
      assert.equal(last.body.scope, "ip");
    } finally {
      await new Promise<void>((resolve, reject) => {
        limitedServer.close((error) => (error ? reject(error) : resolve()));
      });
      await limitedPool.end();
      restoreEnv(previous);
    }
  });

  test("stores and returns quoted or marked-up login fields as plain text", async () => {
    const username = unique("plain");
    const email = `ann"lee-${username}@example.test`;
    const password = `pa"ss<b>word</b>`;
    const device = fingerprint("plain");
    const registered = await post(
      "/auth/register",
      { username, email, password },
      undefined,
      device
    );
    assert.equal(registered.status, 201);
    assert.equal(registered.body.user?.email, email);
    assert.equal(registered.body.user?.displayName, username);
    assert.equal(registered.body.user?.username, username);

    const stored = await pool.query(
      `SELECT username, email, display_name FROM casino.users WHERE id = $1`,
      [registered.body.user?.id]
    );
    assert.equal(stored.rows[0].email, email);
    assert.equal(stored.rows[0].display_name, username);
    assert.equal(stored.rows[0].username, username);

    const quotedLogin = await post(
      "/auth/login",
      { identifier: email, password },
      undefined,
      fingerprint("plain-login")
    );
    assert.equal(quotedLogin.status, 200);
    assert.equal(quotedLogin.body.user?.email, email);
    assert.equal(quotedLogin.body.user?.displayName, username);
    assert.ok(quotedLogin.body.accessToken);

    const markupIdentifier = `${username}"<script>`;
    const injected = await post(
      "/auth/login",
      { identifier: markupIdentifier, password: `" OR '1'='1` },
      undefined,
      fingerprint("plain-bad")
    );
    assert.ok(injected.status === 400 || injected.status === 401);
    assert.equal(injected.body.accessToken, undefined);
    assert.equal(injected.body.refreshToken, undefined);

    const stillNormal = await post(
      "/auth/login",
      { identifier: username, password },
      undefined,
      fingerprint("plain-ok")
    );
    assert.equal(stillNormal.status, 200);
    assert.equal(stillNormal.body.user?.id, registered.body.user?.id);
    assert.equal(stillNormal.body.user?.email, email);
    assert.equal(stillNormal.body.user?.username, username);

    const unchanged = await pool.query(
      `SELECT username, email, display_name, status FROM casino.users WHERE id = $1`,
      [registered.body.user?.id]
    );
    assert.equal(unchanged.rows[0].username, username);
    assert.equal(unchanged.rows[0].email, email);
    assert.equal(unchanged.rows[0].display_name, username);
    assert.equal(unchanged.rows[0].status, "active");
  });

  test("returns an OAuth display name with quotes or markup as the same plain text", async () => {
    const subject = unique("dn");
    const token = `google-name-${subject}`;
    const displayName = `Ann "Ace" <b>Lee</b>`;
    mockOAuthHttp({
      google: {
        [token]: {
          body: {
            aud: "google-client-id.test",
            iss: "https://accounts.google.com",
            sub: subject,
            email: `${subject}@example.test`,
            name: displayName,
            exp: Math.floor(Date.now() / 1000) + 3600
          }
        }
      }
    });
    try {
      const created = await post("/auth/oauth", { provider: "google", token });
      assert.equal(created.status, 200);
      assert.equal(created.body.user?.displayName, displayName);
      assert.ok(created.body.accessToken);

      const stored = await pool.query(`SELECT display_name FROM casino.users WHERE id = $1`, [
        created.body.user?.id
      ]);
      assert.equal(stored.rows[0].display_name, displayName);
    } finally {
      resetOAuthFetch();
    }
  });

  test("logs in with a valid phone and rejects a wrong password", async () => {
    const phone = `09${Math.floor(10000000 + Math.random() * 89999999)}`;
    const registered = await post("/auth/register", { phone, password: "password1" });
    assert.equal(registered.status, 201);
    assert.equal(registered.body.user?.phone, phone);

    const loggedIn = await post("/auth/login", { identifier: phone, password: "password1" });
    assert.equal(loggedIn.status, 200);
    assert.equal(loggedIn.body.user?.id, registered.body.user?.id);
    assert.equal(loggedIn.body.user?.phone, phone);
    assert.ok(loggedIn.body.accessToken);
    assert.equal(loggedIn.body.wallet?.available, "1000");

    const rejected = await post("/auth/login", { identifier: phone, password: "wrong-password" });
    assert.equal(rejected.status, 401);
    assert.equal(rejected.body.error, "INVALID_CREDENTIALS");
    assert.equal(rejected.body.accessToken, undefined);
  });

  test("accepts configured Google and Facebook OAuth and rejects an unknown provider", async () => {
    const listed = await get("/auth/oauth/providers");
    assert.equal(listed.status, 200);
    assert.deepEqual(
      listed.body.providers?.map((provider) => provider.name),
      ["google", "facebook"]
    );

    const googleSubject = unique("g");
    const googleToken = `google-sec-${googleSubject}`;
    const facebookSubject = unique("f");
    const facebookToken = `fb-sec-${facebookSubject}`;
    mockOAuthHttp({
      google: {
        [googleToken]: {
          body: {
            aud: "google-client-id.test",
            iss: "https://accounts.google.com",
            sub: googleSubject,
            email: `${googleSubject}@example.test`,
            name: "Google User",
            exp: Math.floor(Date.now() / 1000) + 3600
          }
        }
      },
      facebookDebug: {
        [facebookToken]: {
          body: { data: { is_valid: true, app_id: "facebook-app-id.test", user_id: facebookSubject } }
        }
      },
      facebookMe: {
        [facebookToken]: {
          body: { id: facebookSubject, name: "Facebook User", email: `${facebookSubject}@example.test` }
        }
      }
    });
    try {
      const google = await post("/auth/oauth", { provider: "google", token: googleToken });
      assert.equal(google.status, 200);
      assert.ok(google.body.accessToken);

      const facebook = await post("/auth/oauth", { provider: "facebook", token: facebookToken });
      assert.equal(facebook.status, 200);
      assert.ok(facebook.body.accessToken);

      const unknown = await post("/auth/oauth", { provider: "twitter", token: "anything" });
      assert.equal(unknown.status, 400);
      assert.equal(unknown.body.error, "OAUTH_PROVIDER_UNKNOWN");
      assert.equal(unknown.body.accessToken, undefined);

      const stub = await post("/auth/oauth", { provider: "stub", token: "stub.anything.sig" });
      assert.equal(stub.status, 400);
      assert.equal(stub.body.error, "OAUTH_PROVIDER_UNKNOWN");
    } finally {
      resetOAuthFetch();
    }
  });

  test("issues a 2FA session only after a correct OTP and locks after repeated wrong codes", async () => {
    const username = unique("otp");
    const device = fingerprint("otp");
    const registered = await post(
      "/auth/register",
      { username, email: `${username}@example.test`, password: "password1" },
      undefined,
      device
    );
    assert.equal(registered.status, 201);

    const enable = await post("/auth/2fa/enable", {}, registered.body.accessToken, device);
    assert.equal(enable.status, 200);
    const enableCode = peekDevOtp(String(enable.body.challengeId ?? ""));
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
    assert.equal(challenged.body.refreshToken, undefined);

    const beforeOtp = await get("/auth/devices", registered.body.accessToken, device);
    assert.equal(beforeOtp.status, 200);

    const wrong = await post(
      "/auth/otp/verify",
      { challengeId: challenged.body.challengeId, code: "000000" },
      undefined,
      device
    );
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error, "OTP_INVALID");
    assert.equal(wrong.body.accessToken, undefined);

    const loginCode = peekDevOtp(String(challenged.body.challengeId ?? ""));
    assert.ok(loginCode);
    const verified = await post(
      "/auth/otp/verify",
      { challengeId: challenged.body.challengeId, code: loginCode },
      undefined,
      device
    );
    assert.equal(verified.status, 200);
    assert.ok(verified.body.accessToken);
    assert.ok(verified.body.refreshToken);

    const lockUser = unique("lock");
    const lockDevice = fingerprint("lock");
    const lockAccount = await post(
      "/auth/register",
      { username: lockUser, email: `${lockUser}@example.test`, password: "password1" },
      undefined,
      lockDevice
    );
    const lockEnable = await post("/auth/2fa/enable", {}, lockAccount.body.accessToken, lockDevice);
    const lockEnableCode = peekDevOtp(String(lockEnable.body.challengeId ?? ""));
    assert.ok(lockEnableCode);
    await post(
      "/auth/2fa/enable/confirm",
      { challengeId: lockEnable.body.challengeId, code: lockEnableCode },
      lockAccount.body.accessToken,
      lockDevice
    );

    const lockChallenge = await post(
      "/auth/login",
      { identifier: lockUser, password: "password1" },
      undefined,
      lockDevice
    );
    assert.equal(lockChallenge.body.requiresTwoFactor, true);
    assert.equal(lockChallenge.body.accessToken, undefined);

    for (let i = 0; i < 4; i += 1) {
      const attempt = await post(
        "/auth/otp/verify",
        { challengeId: lockChallenge.body.challengeId, code: "111111" },
        undefined,
        lockDevice
      );
      assert.equal(attempt.status, 401);
      assert.equal(attempt.body.error, "OTP_INVALID");
    }
    const locked = await post(
      "/auth/otp/verify",
      { challengeId: lockChallenge.body.challengeId, code: "111111" },
      undefined,
      lockDevice
    );
    assert.equal(locked.status, 423);
    assert.equal(locked.body.error, "OTP_LOCKED");
    assert.equal(locked.body.accessToken, undefined);

    const lockedLogin = await post(
      "/auth/login",
      { identifier: lockUser, password: "password1" },
      undefined,
      lockDevice
    );
    assert.equal(lockedLogin.status, 423);
    assert.equal(lockedLogin.body.error, "OTP_LOCKED");
    assert.equal(lockedLogin.body.accessToken, undefined);
  });

  test("applies rate limits per device fingerprint", async () => {
    const previous = {
      AUTH_RATE_LIMIT_IP: process.env.AUTH_RATE_LIMIT_IP,
      AUTH_RATE_LIMIT_USER: process.env.AUTH_RATE_LIMIT_USER,
      AUTH_RATE_LIMIT_FINGERPRINT: process.env.AUTH_RATE_LIMIT_FINGERPRINT,
      RATE_LIMIT_WINDOW_MS: process.env.RATE_LIMIT_WINDOW_MS
    };
    process.env.AUTH_RATE_LIMIT_IP = "10000";
    process.env.AUTH_RATE_LIMIT_USER = "10000";
    process.env.AUTH_RATE_LIMIT_FINGERPRINT = "3";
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
    const shared = fingerprint("rl-fp");

    try {
      let last = { status: 0, body: {} as JsonBody };
      for (let i = 0; i < 3; i += 1) {
        last = await post(
          "/auth/login",
          { identifier: "nobodyxx", password: "password1" },
          undefined,
          shared,
          { "x-forwarded-for": `198.51.100.${i + 10}` },
          url
        );
        assert.notEqual(last.status, 429);
      }
      last = await post(
        "/auth/login",
        { identifier: "nobodyxx", password: "password1" },
        undefined,
        shared,
        { "x-forwarded-for": "198.51.100.40" },
        url
      );
      assert.equal(last.status, 429);
      assert.equal(last.body.error, "RATE_LIMITED");
      assert.equal(last.body.scope, "fingerprint");

      const otherDevice = await post(
        "/auth/login",
        { identifier: "nobodyxx", password: "password1" },
        undefined,
        fingerprint("rl-fp-other"),
        { "x-forwarded-for": "198.51.100.41" },
        url
      );
      assert.notEqual(otherDevice.status, 429);
    } finally {
      await new Promise<void>((resolve, reject) => {
        limitedServer.close((error) => (error ? reject(error) : resolve()));
      });
      await limitedPool.end();
      restoreEnv(previous);
    }
  });

  test("treats SQL metacharacters in login and register fields as literal data", async () => {
    const ownerName = unique("own");
    const otherName = unique("oth");
    const owner = await post(
      "/auth/register",
      { username: ownerName, email: `${ownerName}@example.test`, password: "password1" },
      undefined,
      fingerprint("sql-owner")
    );
    const other = await post(
      "/auth/register",
      { username: otherName, email: `${otherName}@example.test`, password: "password2" },
      undefined,
      fingerprint("sql-other")
    );
    assert.equal(owner.status, 201);
    assert.equal(other.status, 201);

    const beforeCount = await pool.query(`SELECT COUNT(*)::int AS n FROM casino.users`);
    const craftedUsername = `${ownerName}'--`;
    const craftedEmail = `x'or'1-${ownerName}@example.test`;
    const craftedPassword = `password1'--`;

    const registerUsername = await post(
      "/auth/register",
      { username: craftedUsername, password: "password1" },
      undefined,
      fingerprint("sql-reg-user")
    );
    assert.equal(registerUsername.status, 400);
    assert.equal(registerUsername.body.accessToken, undefined);
    assert.equal(registerUsername.body.user, undefined);

    const registerEmail = await post(
      "/auth/register",
      { email: craftedEmail, password: "password1" },
      undefined,
      fingerprint("sql-reg-email")
    );
    assert.equal(registerEmail.status, 201);
    assert.equal(registerEmail.body.user?.email, craftedEmail);
    assert.notEqual(registerEmail.body.user?.id, owner.body.user?.id);
    assert.notEqual(registerEmail.body.user?.id, other.body.user?.id);

    const storedEmail = await pool.query(`SELECT email FROM casino.users WHERE id = $1`, [
      registerEmail.body.user?.id
    ]);
    assert.equal(storedEmail.rows[0].email, craftedEmail);

    const craftedLogins = [
      { identifier: craftedUsername, password: "password1" },
      { identifier: ownerName, password: craftedPassword },
      { identifier: `${ownerName}@example.test`, password: `" OR "1"="1` },
      { identifier: `${ownerName}' OR '1'='1`, password: "password1" },
      { identifier: `missing'--@example.test`, password: "password1" }
    ];
    for (const attempt of craftedLogins) {
      const result = await post("/auth/login", attempt, undefined, fingerprint("sql-login"));
      assert.ok(result.status === 400 || result.status === 401);
      assert.equal(result.body.accessToken, undefined);
      assert.equal(result.body.refreshToken, undefined);
      assert.equal(result.body.user, undefined);
    }

    const afterCount = await pool.query(`SELECT COUNT(*)::int AS n FROM casino.users`);
    assert.equal(afterCount.rows[0].n, beforeCount.rows[0].n + 1);

    const ownerLogin = await post(
      "/auth/login",
      { identifier: ownerName, password: "password1" },
      undefined,
      fingerprint("sql-owner-ok")
    );
    assert.equal(ownerLogin.status, 200);
    assert.equal(ownerLogin.body.user?.id, owner.body.user?.id);
    assert.equal(ownerLogin.body.user?.username, ownerName);
    assert.notEqual(ownerLogin.body.user?.id, other.body.user?.id);

    const otherLogin = await post(
      "/auth/login",
      { identifier: otherName, password: "password2" },
      undefined,
      fingerprint("sql-other-ok")
    );
    assert.equal(otherLogin.status, 200);
    assert.equal(otherLogin.body.user?.id, other.body.user?.id);
    assert.notEqual(otherLogin.body.user?.id, owner.body.user?.id);

    const literalEmailLogin = await post(
      "/auth/login",
      { identifier: craftedEmail, password: "password1" },
      undefined,
      fingerprint("sql-email-ok")
    );
    assert.equal(literalEmailLogin.status, 200);
    assert.equal(literalEmailLogin.body.user?.id, registerEmail.body.user?.id);
    assert.equal(literalEmailLogin.body.user?.email, craftedEmail);
    assert.notEqual(literalEmailLogin.body.user?.id, owner.body.user?.id);
    assert.notEqual(literalEmailLogin.body.user?.id, other.body.user?.id);
  });

  test("returns markup in auth name and identifier fields as text", async () => {
    const username = unique("xss");
    const email = `ann"lee-${username}@example.test`;
    const registered = await post(
      "/auth/register",
      { username, email, password: "password1" },
      undefined,
      fingerprint("xss-reg")
    );
    assert.equal(registered.status, 201);
    assert.match(registered.contentType, /^application\/json\b/);
    assert.equal(registered.body.user?.email, email);
    assert.equal(registered.body.user?.username, username);
    assert.equal(registered.body.user?.displayName, username);

    const loggedIn = await post(
      "/auth/login",
      { identifier: email, password: "password1" },
      undefined,
      fingerprint("xss-login")
    );
    assert.equal(loggedIn.status, 200);
    assert.match(loggedIn.contentType, /^application\/json\b/);
    assert.equal(loggedIn.body.user?.email, email);
    assert.equal(typeof loggedIn.body.user?.email, "string");
    assert.equal(loggedIn.body.user?.displayName, username);

    const subject = unique("xm");
    const token = `google-xss-${subject}`;
    const displayName = `<img src=x onerror=alert(1)>`;
    mockOAuthHttp({
      google: {
        [token]: {
          body: {
            aud: "google-client-id.test",
            iss: "https://accounts.google.com",
            sub: subject,
            email: `${subject}@example.test`,
            name: displayName,
            exp: Math.floor(Date.now() / 1000) + 3600
          }
        }
      }
    });
    try {
      const created = await post("/auth/oauth", { provider: "google", token });
      assert.equal(created.status, 200);
      assert.match(created.contentType, /^application\/json\b/);
      assert.equal(created.body.user?.displayName, displayName);
      assert.equal(typeof created.body.user?.displayName, "string");
      assert.equal(created.body.user?.email, `${subject}@example.test`);

      const stored = await pool.query(
        `SELECT display_name, email FROM casino.users WHERE id = $1`,
        [created.body.user?.id]
      );
      assert.equal(stored.rows[0].display_name, displayName);
      assert.equal(stored.rows[0].email, `${subject}@example.test`);
    } finally {
      resetOAuthFetch();
    }
  });
});
