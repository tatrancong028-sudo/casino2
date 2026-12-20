import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type DbPool } from "@casino/shared";
import {
  AuthError,
  closeAccountRedis,
  confirmTwoFactorChange,
  getDevicesForSession,
  isTwoFactorChallenge,
  login,
  oauthLogin,
  peekDevOtp,
  refresh,
  register,
  resetOAuthFetch,
  setOAuthFetch,
  startTwoFactorChange,
  trustDeviceForSession,
  verifyLoginOtp
} from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.OTP_SENDER ??= "dev";
process.env.OTP_MAX_ATTEMPTS ??= "5";
process.env.NODE_ENV = "test";
process.env.OAUTH_STUB_ENABLED = "false";
process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id.test";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret.test";
process.env.FACEBOOK_APP_ID = "facebook-app-id.test";
process.env.FACEBOOK_APP_SECRET = "facebook-app-secret.test";
process.env.MAX_ACCOUNTS_PER_FINGERPRINT ??= "3";

const pool: DbPool = createPool(
  process.env.DIRECT_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgres://casino:casino@localhost:5432/casino"
);

function unique(prefix: string) {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

function fingerprint(label: string) {
  return `fp-${label}-${randomUUID()}`;
}

before(async () => {
  await pool.query("SELECT 1");
});

after(async () => {
  await pool.end();
  await closeAccountRedis();
});

describe("CORE-T07 session and fingerprint", () => {

  test("kicks the previous session when a new device logs in", async () => {
    const username = unique("kick");
    const firstFp = fingerprint("device-a");
    const secondFp = fingerprint("device-b");
    const registered = await register(pool, {
      username,
      password: "password1",
      fingerprint: firstFp
    });

    const second = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: secondFp
    });
    assert.equal(isTwoFactorChallenge(second), false);

    await assert.rejects(
      () => refresh(pool, registered.refreshToken),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_REFRESH"
    );

    const sessions = await pool.query(
      `SELECT COUNT(*)::int AS n FROM casino.sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [registered.user.id]
    );
    assert.equal(sessions.rows[0].n, 1);
  });

  test("stores fingerprint and does not trust an unknown device", async () => {
    const username = unique("dev");
    const knownFp = fingerprint("known");
    const strangerFp = fingerprint("stranger");
    const registered = await register(pool, {
      username,
      password: "password1",
      fingerprint: knownFp
    });
    assert.equal(registered.device.trusted, false);

    const stored = await pool.query(
      `SELECT fingerprint_hash, trusted FROM casino.user_devices WHERE user_id = $1`,
      [registered.user.id]
    );
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].trusted, false);
    assert.equal(String(stored.rows[0].fingerprint_hash).length, 64);

    const trusted = await trustDeviceForSession(pool, registered.accessToken, knownFp);
    assert.equal(trusted.trusted, true);

    const fromStranger = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: strangerFp
    });
    assert.equal(isTwoFactorChallenge(fromStranger), false);
    if (!isTwoFactorChallenge(fromStranger)) {
      assert.equal(fromStranger.device.trusted, false);
      const devices = await getDevicesForSession(pool, fromStranger.accessToken);
      const stranger = devices.find((device) => device.current);
      const known = devices.find((device) => !device.current);
      assert.equal(stranger?.trusted, false);
      assert.equal(known?.trusted, true);
    }
  });

  test("rejects account clones beyond the fingerprint limit", async () => {
    const shared = fingerprint("clone");
    for (let i = 0; i < 3; i += 1) {
      await register(pool, {
        username: unique(`cl${i}`),
        password: "password1",
        fingerprint: shared
      });
    }
    await assert.rejects(
      () =>
        register(pool, {
          username: unique("clx"),
          password: "password1",
          fingerprint: shared
        }),
      (error: unknown) => error instanceof AuthError && error.code === "DEVICE_CLONE_LIMIT"
    );
  });
});

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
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

describe("CORE-T53 oauth", () => {
  after(() => {
    resetOAuthFetch();
  });

  test("creates an account from a valid Google token and issues JWT", async () => {
    const subject = unique("g");
    const token = `google-id-${subject}`;
    mockOAuthHttp({
      google: {
        [token]: {
          body: {
            aud: "google-client-id.test",
            iss: "https://accounts.google.com",
            sub: subject,
            email: `${subject}@example.test`,
            name: "Google User",
            exp: Math.floor(Date.now() / 1000) + 3600
          }
        }
      }
    });
    const created = await oauthLogin(pool, {
      provider: "google",
      token,
      fingerprint: fingerprint("oauth-google-new")
    });
    assert.equal(isTwoFactorChallenge(created), false);
    if (!isTwoFactorChallenge(created)) {
      assert.ok(created.accessToken);
      assert.equal(created.tokenType, "Bearer");
      assert.equal(created.wallet.available, "1000");
      const identities = await pool.query(
        `SELECT provider, provider_subject FROM casino.user_oauth_identities WHERE user_id = $1`,
        [created.user.id]
      );
      assert.equal(identities.rows[0].provider, "google");
      assert.equal(identities.rows[0].provider_subject, subject);
    }
  });

  test("creates an account from a valid Facebook token and issues JWT", async () => {
    const subject = unique("f");
    const token = `fb-access-${subject}`;
    mockOAuthHttp({
      facebookDebug: {
        [token]: {
          body: { data: { is_valid: true, app_id: "facebook-app-id.test", user_id: subject } }
        }
      },
      facebookMe: {
        [token]: { body: { id: subject, name: "Facebook User", email: `${subject}@example.test` } }
      }
    });
    const created = await oauthLogin(pool, {
      provider: "facebook",
      token,
      fingerprint: fingerprint("oauth-facebook-new")
    });
    assert.equal(isTwoFactorChallenge(created), false);
    if (!isTwoFactorChallenge(created)) {
      assert.ok(created.accessToken);
      assert.equal(created.wallet.available, "1000");
    }
  });

  test("links Google oauth to an existing email account", async () => {
    const username = unique("link");
    const email = `${username}@example.test`;
    const registered = await register(pool, {
      username,
      email,
      password: "password1",
      fingerprint: fingerprint("link-reg")
    });
    const subject = unique("gsub");
    const token = `google-link-${subject}`;
    mockOAuthHttp({
      google: {
        [token]: {
          body: {
            aud: "google-client-id.test",
            iss: "accounts.google.com",
            sub: subject,
            email,
            exp: Math.floor(Date.now() / 1000) + 3600
          }
        }
      }
    });
    const linked = await oauthLogin(pool, {
      provider: "google",
      token,
      fingerprint: fingerprint("link-oauth")
    });
    assert.equal(isTwoFactorChallenge(linked), false);
    if (!isTwoFactorChallenge(linked)) {
      assert.equal(linked.user.id, registered.user.id);
      assert.ok(linked.accessToken);
    }
  });

  test("rejects an invalid Google token", async () => {
    mockOAuthHttp({ google: {} });
    await assert.rejects(
      () =>
        oauthLogin(pool, {
          provider: "google",
          token: "google-invalid-token",
          fingerprint: fingerprint("oauth-google-bad")
        }),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_OAUTH_TOKEN"
    );
  });

  test("rejects an invalid Facebook token", async () => {
    mockOAuthHttp({
      facebookDebug: {
        "fb-invalid": { body: { data: { is_valid: false, app_id: "facebook-app-id.test" } } }
      }
    });
    await assert.rejects(
      () =>
        oauthLogin(pool, {
          provider: "facebook",
          token: "fb-invalid",
          fingerprint: fingerprint("oauth-facebook-bad")
        }),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_OAUTH_TOKEN"
    );
  });

  test("returns not-configured when Facebook credentials are missing", async () => {
    const previousId = process.env.FACEBOOK_APP_ID;
    const previousSecret = process.env.FACEBOOK_APP_SECRET;
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;
    try {
      await assert.rejects(
        () =>
          oauthLogin(pool, {
            provider: "facebook",
            token: "anything",
            fingerprint: fingerprint("oauth-facebook-missing")
          }),
        (error: unknown) => error instanceof AuthError && error.code === "OAUTH_PROVIDER_NOT_CONFIGURED"
      );
    } finally {
      process.env.FACEBOOK_APP_ID = previousId;
      process.env.FACEBOOK_APP_SECRET = previousSecret;
    }
  });

  test("returns not-configured when Google credentials are missing", async () => {
    const previousId = process.env.GOOGLE_OAUTH_CLIENT_ID;
    const previousSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    try {
      await assert.rejects(
        () =>
          oauthLogin(pool, {
            provider: "google",
            token: "anything",
            fingerprint: fingerprint("oauth-google-missing")
          }),
        (error: unknown) => error instanceof AuthError && error.code === "OAUTH_PROVIDER_NOT_CONFIGURED"
      );
    } finally {
      process.env.GOOGLE_OAUTH_CLIENT_ID = previousId;
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = previousSecret;
    }
  });

  test("does not treat stub as Google or Facebook", async () => {
    await assert.rejects(
      () =>
        oauthLogin(pool, {
          provider: "stub",
          token: "stub.anything.sig",
          fingerprint: fingerprint("oauth-stub-off")
        }),
      (error: unknown) => error instanceof AuthError && error.code === "OAUTH_PROVIDER_UNKNOWN"
    );
  });
});

describe("CORE-T54 two-factor otp", () => {
  test("login with 2FA enabled issues a session only after a correct otp", async () => {
    const username = unique("tfa");
    const fp = fingerprint("tfa");
    const registered = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1",
      fingerprint: fp
    });

    const enable = await startTwoFactorChange(pool, {
      accessToken: registered.accessToken,
      fingerprint: fp,
      enable: true
    });
    const enableCode = peekDevOtp(enable.challengeId);
    assert.ok(enableCode);
    const enabled = await confirmTwoFactorChange(pool, {
      accessToken: registered.accessToken,
      fingerprint: fp,
      challengeId: enable.challengeId,
      code: enableCode,
      enable: true
    });
    assert.equal(enabled.twoFactorEnabled, true);

    const challenged = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: fp
    });
    assert.equal(isTwoFactorChallenge(challenged), true);
    if (!isTwoFactorChallenge(challenged)) throw new Error("expected otp challenge");
    assert.equal("accessToken" in challenged, false);

    const stillOld = await refresh(pool, registered.refreshToken);
    assert.ok(stillOld.accessToken);

    await assert.rejects(
      () =>
        verifyLoginOtp(pool, {
          challengeId: challenged.challengeId,
          code: "000000",
          fingerprint: fp
        }),
      (error: unknown) => error instanceof AuthError && error.code === "OTP_INVALID"
    );

    const loginCode = peekDevOtp(challenged.challengeId);
    assert.ok(loginCode);
    const verified = await verifyLoginOtp(pool, {
      challengeId: challenged.challengeId,
      code: loginCode,
      fingerprint: fp
    });
    assert.ok(verified.accessToken);

    const disable = await startTwoFactorChange(pool, {
      accessToken: verified.accessToken,
      fingerprint: fp,
      enable: false
    });
    const disableCode = peekDevOtp(disable.challengeId);
    assert.ok(disableCode);
    const disabled = await confirmTwoFactorChange(pool, {
      accessToken: verified.accessToken,
      fingerprint: fp,
      challengeId: disable.challengeId,
      code: disableCode,
      enable: false
    });
    assert.equal(disabled.twoFactorEnabled, false);

    const afterDisable = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: fp
    });
    assert.equal(isTwoFactorChallenge(afterDisable), false);
  });

  test("locks otp verification after too many wrong attempts", async () => {
    const username = unique("lock");
    const fp = fingerprint("lock");
    const registered = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1",
      fingerprint: fp
    });
    const enable = await startTwoFactorChange(pool, {
      accessToken: registered.accessToken,
      fingerprint: fp,
      enable: true
    });
    const enableCode = peekDevOtp(enable.challengeId);
    assert.ok(enableCode);
    await confirmTwoFactorChange(pool, {
      accessToken: registered.accessToken,
      fingerprint: fp,
      challengeId: enable.challengeId,
      code: enableCode,
      enable: true
    });

    const challenged = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: fp
    });
    assert.equal(isTwoFactorChallenge(challenged), true);
    if (!isTwoFactorChallenge(challenged)) throw new Error("expected otp challenge");

    for (let i = 0; i < 4; i += 1) {
      await assert.rejects(
        () =>
          verifyLoginOtp(pool, {
            challengeId: challenged.challengeId,
            code: "111111",
            fingerprint: fp
          }),
        (error: unknown) => error instanceof AuthError && error.code === "OTP_INVALID"
      );
    }
    await assert.rejects(
      () =>
        verifyLoginOtp(pool, {
          challengeId: challenged.challengeId,
          code: "111111",
          fingerprint: fp
        }),
      (error: unknown) => error instanceof AuthError && error.code === "OTP_LOCKED"
    );
    await assert.rejects(
      () =>
        login(pool, {
          identifier: username,
          password: "password1",
          fingerprint: fp
        }),
      (error: unknown) => error instanceof AuthError && error.code === "OTP_LOCKED"
    );
  });
});
