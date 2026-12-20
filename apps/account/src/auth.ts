import {
  createPool,
  requireEnv,
  withTransaction,
  type DbPool
} from "@casino/shared";
import { ensureUserAccountsTx, grantTx } from "@casino/ledger";
import { AuthError } from "./errors.js";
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
import { hashPassword, verifyPassword } from "./password.js";
import {
  hashRefreshToken,
  newRefreshToken,
  refreshTtlSeconds,
  signAccessToken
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
};

export type RegisterInput = {
  username?: string;
  email?: string;
  phone?: string;
  password: string;
  ip?: string;
  userAgent?: string;
};

export type LoginInput = {
  identifier: string;
  password: string;
  ip?: string;
  userAgent?: string;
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

async function issueSession(
  pool: DbPool,
  user: PublicUser,
  meta: { ip?: string; userAgent?: string }
): Promise<AuthTokens> {
  const refreshToken = newRefreshToken();
  const refreshHash = hashRefreshToken(refreshToken);
  const ttl = refreshTtlSeconds();

  const session = await withTransaction(pool, async (client) => {
    await client.query(
      `UPDATE sessions
       SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id]
    );
    const inserted = await client.query(
      `INSERT INTO sessions (user_id, refresh_token_hash, ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' seconds')::interval)
       RETURNING id`,
      [user.id, refreshHash, meta.ip ?? null, meta.userAgent ?? null, String(ttl)]
    );
    return inserted.rows[0].id as string;
  });

  const wallet = await pool.query(
    `SELECT available_balance::text, locked_balance::text
     FROM casino.wallets WHERE user_id = $1`,
    [user.id]
  );

  return {
    accessToken: await signAccessToken({ sub: user.id, sid: session }),
    refreshToken,
    tokenType: "Bearer",
    expiresIn: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    user,
    wallet: {
      available: wallet.rows[0]?.available_balance ?? "0",
      locked: wallet.rows[0]?.locked_balance ?? "0"
    }
  };
}

async function writeLoginHistory(
  pool: DbPool,
  input: {
    userId?: string;
    ip?: string;
    userAgent?: string;
    success: boolean;
    failureReason?: string;
  }
) {
  await pool.query(
    `INSERT INTO casino.login_history (user_id, ip, user_agent, success, failure_reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.userId ?? null, input.ip ?? null, input.userAgent ?? null, input.success, input.failureReason ?? null]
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

export async function register(pool: DbPool, input: RegisterInput): Promise<AuthTokens> {
  const password = input.password ?? "";
  const usernameInput = input.username?.trim() ? normalizeUsername(input.username) : null;
  const email = input.email?.trim() ? normalizeEmail(input.email) : null;
  const phone = input.phone?.trim() ? normalizePhone(input.phone) : null;

  assertPassword(password);
  if (!usernameInput && !email && !phone) {
    throw new AuthError("IDENTIFIER_REQUIRED", "Username, email, or phone is required");
  }
  if (usernameInput) assertUsername(usernameInput);
  if (email) assertEmail(email);
  if (phone) assertPhone(phone);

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

  await writeLoginHistory(pool, {
    userId: user.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });

  return issueSession(pool, user, input);
}

async function findUserByIdentifier(pool: DbPool, identifier: string) {
  const parsed = parseLoginIdentifier(identifier);
  const username = parsed.kind === "username" ? parsed.value : normalizeUsername(identifier);
  const email = parsed.kind === "email" ? parsed.value : normalizeEmail(identifier);
  const phone = parsed.kind === "phone" ? parsed.value : normalizePhone(identifier);
  const result = await pool.query(
    `SELECT u.id, u.username, u.email, u.phone, u.display_name, u.status,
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
        password_hash: string;
      }
    | undefined;
}

export async function login(pool: DbPool, input: LoginInput): Promise<AuthTokens> {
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

  await writeLoginHistory(pool, {
    userId: user.id,
    ip: input.ip,
    userAgent: input.userAgent,
    success: true
  });

  return issueSession(pool, publicUser(user), input);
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
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.username, u.email, u.phone, u.display_name, u.status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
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
      `INSERT INTO sessions (user_id, refresh_token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 || ' seconds')::interval)
       RETURNING id`,
      [row.user_id, nextHash, String(refreshTtlSeconds())]
    );
    await client.query(`UPDATE sessions SET replaced_by_session_id = $2 WHERE id = $1`, [
      row.id,
      inserted.rows[0].id
    ]);

    return {
      sessionId: inserted.rows[0].id as string,
      user: publicUser(row)
    };
  });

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
    }
  };
}

export async function revoke(
  pool: DbPool,
  input: { refreshToken?: string; sessionId?: string }
): Promise<{ revoked: boolean }> {
  if (input.refreshToken) {
    const result = await pool.query(
      `UPDATE casino.sessions
       SET revoked_at = now()
       WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
      [hashRefreshToken(input.refreshToken)]
    );
    return { revoked: (result.rowCount ?? 0) > 0 };
  }
  if (input.sessionId) {
    const result = await pool.query(
      `UPDATE casino.sessions
       SET revoked_at = now()
       WHERE id = $1 AND revoked_at IS NULL`,
      [input.sessionId]
    );
    return { revoked: (result.rowCount ?? 0) > 0 };
  }
  throw new AuthError("REVOKE_TARGET_REQUIRED", "Refresh token or session is required");
}

export function createAccountPool() {
  return createPool();
}
