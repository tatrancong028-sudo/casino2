import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createPool, type DbPool } from "@casino/shared";
import {
  AuthError,
  closeAccountRedis,
  getDevicesForSession,
  isTwoFactorChallenge,
  login,
  refresh,
  register,
  revoke,
  verifyAccessToken
} from "../src/index.js";

process.env.JWT_SECRET ??= "dev-only-change-me-use-32-chars-min";
process.env.NEW_USER_GRANT_XU ??= "1000";
process.env.REDIS_URL ??= "redis://localhost:6379";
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

describe("auth flows", () => {
  before(async () => {
    await pool.query("SELECT 1");
  });

  after(async () => {
    await pool.end();
    await closeAccountRedis();
  });

  test("registers with username, email, or phone and grants coins through the ledger", async () => {
    const username = unique("reg");
    const emailUser = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1",
      fingerprint: fingerprint("reg")
    });
    assert.equal(emailUser.wallet.available, "1000");
    assert.equal(emailUser.wallet.locked, "0");
    assert.ok(emailUser.accessToken);
    assert.ok(emailUser.refreshToken);
    assert.equal(emailUser.device.trusted, false);

    const journals = await pool.query(
      `SELECT j.operation, i.idempotency_key
       FROM casino.ledger_idempotency i
       JOIN casino.ledger_journals j
         ON j.id = i.journal_id AND j.created_at = i.journal_created_at
       WHERE i.idempotency_key = $1`,
      [`account:grant:signup:${emailUser.user.id}`]
    );
    assert.equal(journals.rowCount, 1);
    assert.equal(journals.rows[0].operation, "GRANT");

    const entries = await pool.query(
      `SELECT COUNT(*)::int AS n FROM casino.ledger_entries e
       JOIN casino.ledger_journals j ON j.id = e.journal_id AND j.created_at = e.created_at
       WHERE j.business_ref = $1`,
      [`signup:${emailUser.user.id}`]
    );
    assert.equal(entries.rows[0].n, 2);

    const phoneName = unique("ph");
    const phoneUser = await register(pool, {
      username: phoneName,
      phone: `09${Math.floor(10000000 + Math.random() * 89999999)}`,
      password: "password1",
      fingerprint: fingerprint("phone")
    });
    assert.equal(phoneUser.wallet.available, "1000");
  });

  test("registers with email only and grants coins through the ledger", async () => {
    const email = `${unique("em")}@example.test`;
    const created = await register(pool, {
      email,
      password: "password1",
      fingerprint: fingerprint("email")
    });
    assert.equal(created.user.email, email);
    assert.equal(created.user.phone, null);
    assert.match(created.user.username, /^[a-z0-9_]{3,32}$/);
    assert.equal(created.wallet.available, "1000");

    const journals = await pool.query(
      `SELECT j.operation
       FROM casino.ledger_idempotency i
       JOIN casino.ledger_journals j
         ON j.id = i.journal_id AND j.created_at = i.journal_created_at
       WHERE i.idempotency_key = $1`,
      [`account:grant:signup:${created.user.id}`]
    );
    assert.equal(journals.rowCount, 1);
    assert.equal(journals.rows[0].operation, "GRANT");

    const loggedIn = await login(pool, {
      identifier: email,
      password: "password1",
      fingerprint: fingerprint("email-login")
    });
    assert.equal(isTwoFactorChallenge(loggedIn), false);
    if (!isTwoFactorChallenge(loggedIn)) {
      assert.equal(loggedIn.user.id, created.user.id);
    }
  });

  test("registers with phone only and grants coins through the ledger", async () => {
    const phone = `07${Math.floor(10000000 + Math.random() * 89999999)}`;
    const created = await register(pool, {
      phone,
      password: "password1",
      fingerprint: fingerprint("phone-only")
    });
    assert.equal(created.user.phone, phone);
    assert.equal(created.user.email, null);
    assert.match(created.user.username, /^[a-z0-9_]{3,32}$/);
    assert.equal(created.wallet.available, "1000");

    const journals = await pool.query(
      `SELECT j.operation
       FROM casino.ledger_idempotency i
       JOIN casino.ledger_journals j
         ON j.id = i.journal_id AND j.created_at = i.journal_created_at
       WHERE i.idempotency_key = $1`,
      [`account:grant:signup:${created.user.id}`]
    );
    assert.equal(journals.rowCount, 1);
    assert.equal(journals.rows[0].operation, "GRANT");

    const loggedIn = await login(pool, {
      identifier: phone,
      password: "password1",
      fingerprint: fingerprint("phone-login")
    });
    assert.equal(isTwoFactorChallenge(loggedIn), false);
    if (!isTwoFactorChallenge(loggedIn)) {
      assert.equal(loggedIn.user.id, created.user.id);
    }
  });

  test("registers with username only", async () => {
    const username = unique("uo");
    const created = await register(pool, {
      username,
      password: "password1",
      fingerprint: fingerprint("username")
    });
    assert.equal(created.user.username, username);
    assert.equal(created.wallet.available, "1000");
    const loggedIn = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: fingerprint("username-login")
    });
    assert.equal(isTwoFactorChallenge(loggedIn), false);
    if (!isTwoFactorChallenge(loggedIn)) {
      assert.equal(loggedIn.user.id, created.user.id);
    }
  });

  test("logs in with username, email, or phone", async () => {
    const username = unique("log");
    const email = `${username}@example.test`;
    const phone = `08${Math.floor(10000000 + Math.random() * 89999999)}`;
    await register(pool, {
      username,
      email,
      phone,
      password: "password1",
      fingerprint: fingerprint("ident")
    });

    const byUsername = await login(pool, {
      identifier: username,
      password: "password1",
      fingerprint: fingerprint("ident-u")
    });
    const byEmail = await login(pool, {
      identifier: email,
      password: "password1",
      fingerprint: fingerprint("ident-e")
    });
    const byPhone = await login(pool, {
      identifier: phone,
      password: "password1",
      fingerprint: fingerprint("ident-p")
    });
    assert.equal(isTwoFactorChallenge(byUsername), false);
    assert.equal(isTwoFactorChallenge(byEmail), false);
    assert.equal(isTwoFactorChallenge(byPhone), false);
    if (!isTwoFactorChallenge(byUsername) && !isTwoFactorChallenge(byEmail) && !isTwoFactorChallenge(byPhone)) {
      assert.equal(byUsername.user.username, username);
      assert.equal(byEmail.user.username, username);
      assert.equal(byPhone.user.username, username);
    }
  });

  test("rejects a wrong password and revokes refresh tokens", async () => {
    const username = unique("tok");
    const fp = fingerprint("tok");
    const registered = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1",
      fingerprint: fp
    });

    await assert.rejects(
      () => login(pool, { identifier: username, password: "wrong-password", fingerprint: fp }),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_CREDENTIALS"
    );

    const rotated = await refresh(pool, registered.refreshToken);
    assert.notEqual(rotated.refreshToken, registered.refreshToken);
    assert.equal(rotated.user.id, registered.user.id);
    assert.equal(rotated.wallet.available, "1000");
    const claims = await verifyAccessToken(rotated.accessToken);
    assert.equal(claims.sub, registered.user.id);
    const devices = await getDevicesForSession(pool, rotated.accessToken);
    assert.ok(devices.length >= 1);

    await assert.rejects(
      () => refresh(pool, registered.refreshToken),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_REFRESH"
    );

    const revoked = await revoke(pool, { refreshToken: rotated.refreshToken });
    assert.equal(revoked.revoked, true);

    await assert.rejects(
      () => refresh(pool, rotated.refreshToken),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_REFRESH"
    );
  });

  test("stores an argon2id password hash", async () => {
    const username = unique("hash");
    const created = await register(pool, {
      username,
      email: `${username}@example.test`,
      password: "password1",
      fingerprint: fingerprint("hash")
    });
    const creds = await pool.query(
      `SELECT password_hash, password_algo FROM casino.user_credentials WHERE user_id = $1`,
      [created.user.id]
    );
    assert.equal(creds.rows[0].password_algo, "argon2id");
    assert.match(creds.rows[0].password_hash, /^\$argon2id\$/);
    assert.equal(creds.rows[0].password_hash.includes("password1"), false);
  });
});
