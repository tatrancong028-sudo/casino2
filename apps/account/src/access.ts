import type { DbPool } from "@casino/shared";
import { AuthError } from "./errors.js";
import { verifyAccessToken, type AccessClaims } from "./tokens.js";

export async function authenticateAccessToken(
  pool: DbPool,
  token: string | undefined
): Promise<AccessClaims> {
  if (!token) {
    throw new AuthError("TOKEN_REQUIRED", "Access token is required", 401);
  }

  let claims: AccessClaims;
  try {
    claims = await verifyAccessToken(token);
  } catch {
    throw new AuthError("INVALID_TOKEN", "Access token is invalid", 401);
  }

  const result = await pool.query(
    `SELECT s.revoked_at, s.expires_at, u.status
     FROM casino.sessions s
     JOIN casino.users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.user_id = $2`,
    [claims.sid, claims.sub]
  );
  const row = result.rows[0] as
    | { revoked_at: Date | null; expires_at: Date; status: string }
    | undefined;

  if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
    throw new AuthError("SESSION_REVOKED", "Session is missing, revoked, or expired", 401);
  }
  if (row.status !== "active") {
    throw new AuthError("ACCOUNT_LOCKED", "Account is locked", 403);
  }

  return claims;
}
