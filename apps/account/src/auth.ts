import {
  createPool,
  requireEnv,
  withTransaction,
  type DbPool
} from "@casino/shared";
import { ensureUserAccountsTx, grantTx } from "@casino/ledger";
import {
  assertFingerprintCloneLimit,
  listDevices,
  trustCurrentDevice,
  upsertDevice,
  type DeviceRow
} from "./devices.js";
import { AuthError } from "./errors.js";
import { requireFingerprint } from "./fingerprint.js";
import {
  assertEmail,
  assertPassword,
  assertPhone,
  assertUsername,
  normalizeEmail,
  normalizePhone,
  normalizeUsername,
  parseLoginIdentifier,
  usernameCandidateFromEmail,
  usernameCandidateFromPhone,
  withUsernameSuffix
} from "./identity.js";
import { verifyOAuthToken } from "./oauth.js";
import {
  createOtpChallenge,
  maskDestination,
  resendOtpChallenge,
  verifyOtpChallenge,
  type OtpPurpose
} from "./otp.js";
import { hashPassword, verifyPassword } from "./password.js";
import { getAccountRedis } from "./redis.js";
import {
  hashRefreshToken,
  newRefreshToken,
  refreshTtlSeconds,
  signAccessToken,
  verifyAccessToken
} from "./tokens.js";

export type PublicUser = {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  displayName: string;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: PublicUser;
  wallet: { available: string; locked: string };
  device: { id: string; trusted: boolean };
};

export type TwoFactorChallenge = {
  requiresTwoFactor: true;
  challengeId: string;
  destination: string;
};

export type LoginOutcome = AuthTokens | TwoFactorChallenge;

export type SessionMeta = {
  ip?: string;
  userAgent?: string;
  fingerprint?: string;
};

export type RegisterInput = SessionMeta & {
  username?: string;
  email?: string;
  phone?: string;
  password: string;
};

export type LoginInput = SessionMeta & {
  identifier: string;
  password: string;
};

function signupGrantAmount(): string {
  return requireEnv("NEW_USER_GRANT_XU", "1000");
}

function publicUser(row: {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  display_name: string;
}): PublicUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    phone: row.phone,
    displayName: row.display_name
  };
}

export function isTwoFactorChallenge(value: LoginOutcome): value is TwoFactorChallenge {
  return "requiresTwoFactor" in value && value.requiresTwoFactor === true;
}

async function bindRedisSession(userId: string, sessionId: string): Promise<void> {
  const redis = await getAccountRedis();
  const ttl = refreshTtlSeconds();
  await redis.set(`session:user:${userId}`, sessionId, { EX: ttl });
  await redis.set(`session:active:${sessionId}`, userId, { EX: ttl });
}

async function dropRedisSession(userId: string, sessionId: string): Promise<void> {
  const redis = await getAccountRedis();
  const current = await redis.get(`session:user:${userId}`);
  if (current === sessionId) {
    await redis.del(`session:user:${userId}`);
  }
  await redis.del(`session:active:${sessionId}`);
}

async function claimsFromAccess(accessToken: string) {
  try {
    return await verifyAccessToken(accessToken);
  } catch {
    throw new AuthError("UNAUTHORIZED", "Access token is invalid", 401);
  }
}

export async function assertActiveSession(
  pool: DbPool,
  sessionId: string,
  userId?: string
): Promise<{ userId: string; deviceId: string | null }> {
  const result = await pool.query(
    `SELECT user_id, device_id, revoked_at, expires_at
     FROM casino.sessions
     WHERE id = $1`,
    [sessionId]
  );
  const row = result.rows[0] as
    | { user_id: string; device_id: string | null; revoked_at: string | null; expires_at: string }
    | undefined;
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
    throw new AuthError("SESSION_REVOKED", "Session is revoked or expired", 401);
  }
  if (userId && row.user_id !== userId) {
    throw new AuthError("SESSION_REVOKED", "Session is revoked or expired", 401);
  }
  const redis = await getAccountRedis();
  const active = await redis.get(`session:user:${row.user_id}`);
  if (active && active !== sessionId) {
    throw new AuthError("SESSION_REVOKED", "Session was replaced by a newer login", 401);
  }
  return { userId: row.user_id, deviceId: row.device_id };
}

async function issueSession(
  pool: DbPool,
  user: PublicUser,
  meta: SessionMeta
): Promise<AuthTokens> {
  const fingerprintHash = requireFingerprint(meta.fingerprint);
  const refreshToken = newRefreshToken();
  const refreshHash = hashRefreshToken(refreshToken);
  const ttl = refreshTtlSeconds();

  const issued = await withTransaction(pool, async (client) => {
    const previous = await client.query(
      `SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id]
    );
    const device = await upsertDevice(client, user.id, fingerprintHash);
    await client.query(
      `UPDATE sessions
       SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id]
    );
    const inserted = await client.query(
      `INSERT INTO sessions (user_id, device_id, refresh_token_hash, ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' seconds')::interval)
       RETURNING id`,
      [user.id, device.id, refreshHash, meta.ip ?? null, meta.userAgent ?? null, String(ttl)]
    );
    return {
      sessionId: inserted.rows[0].id as string,
      device,
      previousIds: previous.rows.map((row) => row.id as string)
    };
  });

  const redis = await getAccountRedis();
  for (const previousId of issued.previousIds) {
    await redis.del(`session:active:${previousId}`);
  }
  await bindRedisSession(user.id, issued.sessionId);

  const wallet = await pool.query(
    `SELECT available_balance::text, locked_balance::text
     FROM casino.wallets WHERE user_id = $1`,
    [user.id]
  );

  return {
    accessToken: await signAccessToken({ sub: user.id, sid: issued.sessionId }),
    refreshToken,
    tokenType: "Bearer",
    expiresIn: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    user,
    wallet: {
      available: wallet.rows[0]?.available_balance ?? "0",
      locked: wallet.rows[0]?.locked_balance ?? "0"
    },
    device: issued.device
  };
}

async function writeLoginHistory(
  pool: DbPool,
  input: {
    userId?: string;
    deviceId?: string;
    ip?: string;
    userAgent?: string;
    success: boolean;
    failureReason?: string;
  }
) {
  await pool.query(
    `INSERT INTO casino.login_history (user_id, device_id, ip, user_agent, success, failure_reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.userId ?? null,
      input.deviceId ?? null,
      input.ip ?? null,
      input.userAgent ?? null,
      input.success,
      input.failureReason ?? null
    ]
  );
}

async function allocateUsername(
  pool: DbPool,
  preferred: string | null,
  email: string | null,
  phone: string | null
): Promise<string> {
  if (preferred) {
    assertUsername(preferred);
    return preferred;
  }

  const base = email
    ? usernameCandidateFromEmail(email)
    : usernameCandidateFromPhone(phone ?? "");
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const suffix = attempt === 0 ? "" : `_${Math.random().toString(36).slice(2, 8)}`;
    const candidate = suffix ? withUsernameSuffix(base, suffix) : withUsernameSuffix(base, "");
    assertUsername(candidate);
    const taken = await pool.query(`SELECT 1 FROM casino.users WHERE username = $1`, [candidate]);
    if (taken.rowCount === 0) return candidate;
  }
  throw new AuthError("USERNAME_ALLOCATION_FAILED", "Could not allocate a unique username", 500);
}

async function loadUser(pool: DbPool, userId: string) {
  const result = await pool.query(
    `SELECT id, username, email, phone, display_name, status, two_factor_enabled
     FROM casino.users WHERE id = $1`,
    [userId]
  );
  return result.rows[0] as
    | {
        id: string;
        username: string;
        email: string | null;
        phone: string | null;
        display_name: string;
        status: string;
        two_factor_enabled: boolean;
      }
    | undefined;
}

async function maybeChallenge(
  pool: DbPool,
  user: {
    id: string;
    email: string | null;
    phone: string | null;
    two_factor_enabled: boolean;
  },
  meta: SessionMeta,
  purpose: OtpPurpose = "login"
): Promise<TwoFactorChallenge | null> {
  if (!user.two_factor_enabled) return null;
  const fingerprintHash = requireFingerprint(meta.fingerprint);
  const challenge = await createOtpChallenge({
    userId: user.id,
    purpose,
    destination: maskDestination(user.email, user.phone),
    fingerprintHash,
    ip: meta.ip,
    userAgent: meta.userAgent
  });
  return {
    requiresTwoFactor: true,
    challengeId: challenge.challengeId,
    destination: challenge.destination
  };
}

export async function register(pool: DbPool, input: RegisterInput): Promise<AuthTokens> {
  const password = input.password ?? "";
  const usernameInput = input.username?.trim() ? normalizeUsername(input.username) : null;
  const email = input.email?.trim() ? normalizeEmail(input.email) : null;
  const phone = input.phone?.trim() ? normalizePhone(input.phone) : null;
  const fingerprintHash = requireFingerprint(input.fingerprint);

  assertPassword(password);
  if (!usernameInput && !email && !phone) {
    throw new AuthError("IDENTIFIER_REQUIRED", "Username, email, or phone is required");
  }
  if (usernameInput) assertUsername(usernameInput);
  if (email) assertEmail(email);
  if (phone) assertPhone(phone);

  await assertFingerprintCloneLimit(pool, fingerprintHash);

  const username = await allocateUsername(pool, usernameInput, email, phone);
  const passwordHash = await hashPassword(password);

  let user: PublicUser;
  try {
    user = await withTransaction(pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO users (username, email, phone, display_name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, username, email, phone, display_name`,
        [username, email, phone, username]
      );
      const row = inserted.rows[0];
      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash, password_algo)
         VALUES ($1, $2, 'argon2id')`,
        [row.id, passwordHash]
      );
      await ensureUserAccountsTx(client, row.id);
      await grantTx(client, {
        idempotencyKey: `account:grant:signup:${row.id}`,
        userId: row.id,
        amount: signupGrantAmount(),
        businessRef: `signup:${row.id}`,
        actor: "account"
      });
      return publicUser(row);
    });
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "23505") {
      throw new AuthError("IDENTITY_TAKEN", "Username, email, or phone is already used", 409);
    }
    throw error;
  }

  const tokens = await issueSession(pool, user, input);
  await writeLoginHistory(pool, {
    userId: user.id,
    deviceId: tokens.device.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });

  return tokens;
}

async function findUserByIdentifier(pool: DbPool, identifier: string) {
  const parsed = parseLoginIdentifier(identifier);
  const username = parsed.kind === "username" ? parsed.value : normalizeUsername(identifier);
  const email = parsed.kind === "email" ? parsed.value : normalizeEmail(identifier);
  const phone = parsed.kind === "phone" ? parsed.value : normalizePhone(identifier);
  const result = await pool.query(
    `SELECT u.id, u.username, u.email, u.phone, u.display_name, u.status, u.two_factor_enabled,
            c.password_hash
     FROM casino.users u
     JOIN casino.user_credentials c ON c.user_id = u.id
     WHERE u.username = $1 OR u.email = $2 OR u.phone = $3`,
    [username, email, phone]
  );
  return result.rows[0] as
    | {
        id: string;
        username: string;
        email: string | null;
        phone: string | null;
        display_name: string;
        status: string;
        two_factor_enabled: boolean;
        password_hash: string;
      }
    | undefined;
}

export async function login(pool: DbPool, input: LoginInput): Promise<LoginOutcome> {
  requireFingerprint(input.fingerprint);
  const user = await findUserByIdentifier(pool, input.identifier ?? "");
  const passwordOk = user ? await verifyPassword(user.password_hash, input.password ?? "") : false;

  if (!user || !passwordOk) {
    await writeLoginHistory(pool, {
      userId: user?.id,
      ip: input.ip,
      userAgent: input.userAgent,
      success: false,
      failureReason: "invalid_credentials"
    });
    throw new AuthError("INVALID_CREDENTIALS", "Account or password is incorrect", 401);
  }

  if (user.status !== "active") {
    await writeLoginHistory(pool, {
      userId: user.id,
      ip: input.ip,
      userAgent: input.userAgent,
      success: false,
      failureReason: user.status
    });
    throw new AuthError("ACCOUNT_LOCKED", "Account is locked", 403);
  }

  const challenge = await maybeChallenge(pool, user, input);
  if (challenge) {
    await writeLoginHistory(pool, {
      userId: user.id,
      ip: input.ip,
      userAgent: input.userAgent,
      success: false,
      failureReason: "otp_required"
    });
    return challenge;
  }

  const tokens = await issueSession(pool, publicUser(user), input);
  await writeLoginHistory(pool, {
    userId: user.id,
    deviceId: tokens.device.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });
  return tokens;
}

export async function oauthLogin(
  pool: DbPool,
  input: SessionMeta & { provider: string; token: string }
): Promise<LoginOutcome> {
  const fingerprintHash = requireFingerprint(input.fingerprint);
  const profile = await verifyOAuthToken(input.provider, input.token);
  const email = profile.email?.trim() ? normalizeEmail(profile.email) : null;
  if (email) assertEmail(email);

  const existingIdentity = await pool.query(
    `SELECT user_id FROM casino.user_oauth_identities
     WHERE provider = $1 AND provider_subject = $2`,
    [profile.provider, profile.subject]
  );

  let userId = existingIdentity.rows[0]?.user_id as string | undefined;

  if (!userId && email) {
    const byEmail = await pool.query(`SELECT id FROM casino.users WHERE email = $1`, [email]);
    userId = byEmail.rows[0]?.id as string | undefined;
    if (userId) {
      await pool.query(
        `INSERT INTO casino.user_oauth_identities (user_id, provider, provider_subject)
         VALUES ($1, $2, $3)
         ON CONFLICT (provider, provider_subject) DO NOTHING`,
        [userId, profile.provider, profile.subject]
      );
    }
  }

  if (!userId) {
    await assertFingerprintCloneLimit(pool, fingerprintHash);
    const username = await allocateUsername(pool, null, email, null);
    const displayName = profile.displayName?.trim() || username;
    userId = await withTransaction(pool, async (client) => {
      const inserted = await client.query(
        `INSERT INTO users (username, email, phone, display_name)
         VALUES ($1, $2, NULL, $3)
         RETURNING id`,
        [username, email, displayName.slice(0, 64)]
      );
      const createdId = inserted.rows[0].id as string;
      await client.query(
        `INSERT INTO user_oauth_identities (user_id, provider, provider_subject)
         VALUES ($1, $2, $3)`,
        [createdId, profile.provider, profile.subject]
      );
      await ensureUserAccountsTx(client, createdId);
      await grantTx(client, {
        idempotencyKey: `account:grant:signup:${createdId}`,
        userId: createdId,
        amount: signupGrantAmount(),
        businessRef: `signup:${createdId}`,
        actor: "account"
      });
      return createdId;
    });
  }

  const user = await loadUser(pool, userId);
  if (!user) {
    throw new AuthError("INVALID_OAUTH_TOKEN", "OAuth account could not be loaded", 401);
  }
  if (user.status !== "active") {
    throw new AuthError("ACCOUNT_LOCKED", "Account is locked", 403);
  }

  const challenge = await maybeChallenge(pool, user, input);
  if (challenge) return challenge;

  const tokens = await issueSession(pool, publicUser(user), input);
  await writeLoginHistory(pool, {
    userId: user.id,
    deviceId: tokens.device.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });
  return tokens;
}

export async function verifyLoginOtp(
  pool: DbPool,
  input: SessionMeta & { challengeId: string; code: string }
): Promise<AuthTokens> {
  const fingerprintHash = requireFingerprint(input.fingerprint);
  const challenge = await verifyOtpChallenge(input.challengeId, input.code);
  if (challenge.purpose !== "login") {
    throw new AuthError("OTP_PURPOSE_MISMATCH", "OTP challenge is not a login challenge", 400);
  }
  if (challenge.fingerprintHash !== fingerprintHash) {
    throw new AuthError("DEVICE_MISMATCH", "Fingerprint does not match the OTP challenge", 403);
  }
  const user = await loadUser(pool, challenge.userId);
  if (!user || user.status !== "active") {
    throw new AuthError("ACCOUNT_LOCKED", "Account is locked", 403);
  }
  const tokens = await issueSession(pool, publicUser(user), {
    ...input,
    ip: input.ip ?? challenge.ip,
    userAgent: input.userAgent ?? challenge.userAgent
  });
  await writeLoginHistory(pool, {
    userId: user.id,
    deviceId: tokens.device.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });
  return tokens;
}

export async function startTwoFactorChange(
  pool: DbPool,
  input: {
    accessToken: string;
    fingerprint?: string;
    enable: boolean;
  }
): Promise<{ challengeId: string; destination: string }> {
  const claims = await claimsFromAccess(input.accessToken);
  await assertActiveSession(pool, claims.sid, claims.sub);
  const user = await loadUser(pool, claims.sub);
  if (!user) throw new AuthError("SESSION_REVOKED", "Session is revoked or expired", 401);
  if (input.enable && user.two_factor_enabled) {
    throw new AuthError("TWO_FACTOR_ALREADY_ENABLED", "Two-factor authentication is already enabled");
  }
  if (!input.enable && !user.two_factor_enabled) {
    throw new AuthError("TWO_FACTOR_NOT_ENABLED", "Two-factor authentication is not enabled");
  }
  return createOtpChallenge({
    userId: user.id,
    purpose: input.enable ? "enable_2fa" : "disable_2fa",
    destination: maskDestination(user.email, user.phone),
    fingerprintHash: requireFingerprint(input.fingerprint)
  });
}

export async function confirmTwoFactorChange(
  pool: DbPool,
  input: {
    accessToken: string;
    fingerprint?: string;
    challengeId: string;
    code: string;
    enable: boolean;
  }
): Promise<{ twoFactorEnabled: boolean }> {
  const claims = await claimsFromAccess(input.accessToken);
  await assertActiveSession(pool, claims.sid, claims.sub);
  const challenge = await verifyOtpChallenge(input.challengeId, input.code);
  const expected: OtpPurpose = input.enable ? "enable_2fa" : "disable_2fa";
  if (challenge.userId !== claims.sub || challenge.purpose !== expected) {
    throw new AuthError("OTP_PURPOSE_MISMATCH", "OTP challenge does not match this action", 400);
  }
  if (challenge.fingerprintHash !== requireFingerprint(input.fingerprint)) {
    throw new AuthError("DEVICE_MISMATCH", "Fingerprint does not match the OTP challenge", 403);
  }
  await pool.query(`UPDATE casino.users SET two_factor_enabled = $2, updated_at = now() WHERE id = $1`, [
    claims.sub,
    input.enable
  ]);
  return { twoFactorEnabled: input.enable };
}

export async function sendOtp(challengeId: string): Promise<{ challengeId: string; destination: string }> {
  return resendOtpChallenge(challengeId);
}

export async function refresh(pool: DbPool, refreshToken: string): Promise<AuthTokens> {
  if (!refreshToken) {
    throw new AuthError("REFRESH_REQUIRED", "Refresh token is required", 401);
  }
  const currentHash = hashRefreshToken(refreshToken);
  const nextToken = newRefreshToken();
  const nextHash = hashRefreshToken(nextToken);

  const rotated = await withTransaction(pool, async (client) => {
    const found = await client.query(
      `SELECT s.id, s.user_id, s.device_id, s.expires_at, s.revoked_at,
              u.username, u.email, u.phone, u.display_name, u.status,
              d.trusted
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_devices d ON d.id = s.device_id
       WHERE s.refresh_token_hash = $1
       FOR UPDATE OF s`,
      [currentHash]
    );
    if (found.rowCount !== 1) {
      throw new AuthError("INVALID_REFRESH", "Refresh token is invalid", 401);
    }
    const row = found.rows[0];
    if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AuthError("INVALID_REFRESH", "Refresh token is revoked or expired", 401);
    }
    if (row.status !== "active") {
      throw new AuthError("ACCOUNT_LOCKED", "Account is locked", 403);
    }

    await client.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [row.id]);
    const inserted = await client.query(
      `INSERT INTO sessions (user_id, device_id, refresh_token_hash, expires_at)
       VALUES ($1, $2, $3, now() + ($4 || ' seconds')::interval)
       RETURNING id`,
      [row.user_id, row.device_id, nextHash, String(refreshTtlSeconds())]
    );
    await client.query(`UPDATE sessions SET replaced_by_session_id = $2 WHERE id = $1`, [
      row.id,
      inserted.rows[0].id
    ]);

    return {
      previousSessionId: row.id as string,
      sessionId: inserted.rows[0].id as string,
      user: publicUser({
        id: row.user_id as string,
        username: row.username as string,
        email: (row.email as string | null) ?? null,
        phone: (row.phone as string | null) ?? null,
        display_name: row.display_name as string
      }),
      device: {
        id: (row.device_id as string | null) ?? "",
        trusted: Boolean(row.trusted)
      }
    };
  });

  const redis = await getAccountRedis();
  await redis.del(`session:active:${rotated.previousSessionId}`);
  await bindRedisSession(rotated.user.id, rotated.sessionId);

  const wallet = await pool.query(
    `SELECT available_balance::text, locked_balance::text
     FROM casino.wallets WHERE user_id = $1`,
    [rotated.user.id]
  );

  return {
    accessToken: await signAccessToken({ sub: rotated.user.id, sid: rotated.sessionId }),
    refreshToken: nextToken,
    tokenType: "Bearer",
    expiresIn: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    user: rotated.user,
    wallet: {
      available: wallet.rows[0]?.available_balance ?? "0",
      locked: wallet.rows[0]?.locked_balance ?? "0"
    },
    device: rotated.device
  };
}

export async function revoke(
  pool: DbPool,
  input: { refreshToken?: string; sessionId?: string }
): Promise<{ revoked: boolean }> {
  if (input.refreshToken) {
    const found = await pool.query(
      `SELECT id, user_id FROM casino.sessions
       WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
      [hashRefreshToken(input.refreshToken)]
    );
    const result = await pool.query(
      `UPDATE casino.sessions
       SET revoked_at = now()
       WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
      [hashRefreshToken(input.refreshToken)]
    );
    if (found.rows[0]) {
      await dropRedisSession(found.rows[0].user_id as string, found.rows[0].id as string);
    }
    return { revoked: (result.rowCount ?? 0) > 0 };
  }
  if (input.sessionId) {
    const found = await pool.query(
      `SELECT id, user_id FROM casino.sessions WHERE id = $1 AND revoked_at IS NULL`,
      [input.sessionId]
    );
    const result = await pool.query(
      `UPDATE casino.sessions
       SET revoked_at = now()
       WHERE id = $1 AND revoked_at IS NULL`,
      [input.sessionId]
    );
    if (found.rows[0]) {
      await dropRedisSession(found.rows[0].user_id as string, found.rows[0].id as string);
    }
    return { revoked: (result.rowCount ?? 0) > 0 };
  }
  throw new AuthError("REVOKE_TARGET_REQUIRED", "Refresh token or session is required");
}

export async function getDevicesForSession(
  pool: DbPool,
  accessToken: string
): Promise<DeviceRow[]> {
  const claims = await claimsFromAccess(accessToken);
  const session = await assertActiveSession(pool, claims.sid, claims.sub);
  return listDevices(pool, claims.sub, session.deviceId);
}

export async function trustDeviceForSession(
  pool: DbPool,
  accessToken: string,
  fingerprint: string | undefined
): Promise<{ trusted: true; deviceId: string }> {
  const claims = await claimsFromAccess(accessToken);
  await assertActiveSession(pool, claims.sid, claims.sub);
  return trustCurrentDevice(pool, claims.sub, claims.sid, requireFingerprint(fingerprint));
}

export function createAccountPool() {
  return createPool();
}
