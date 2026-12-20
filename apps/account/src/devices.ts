import type { DbClient, DbPool } from "@casino/shared";
import { AuthError } from "./errors.js";
import { maxAccountsPerFingerprint } from "./fingerprint.js";

export type DeviceRow = {
  id: string;
  trusted: boolean;
  lastSeenAt: string;
  current: boolean;
};

export async function assertFingerprintCloneLimit(
  pool: DbPool,
  fingerprintHash: string,
  userId?: string
): Promise<void> {
  const result = await pool.query(
    `SELECT COUNT(DISTINCT user_id)::int AS n
     FROM casino.user_devices
     WHERE fingerprint_hash = $1
       AND ($2::uuid IS NULL OR user_id <> $2)`,
    [fingerprintHash, userId ?? null]
  );
  if ((result.rows[0]?.n ?? 0) >= maxAccountsPerFingerprint()) {
    throw new AuthError(
      "DEVICE_CLONE_LIMIT",
      "This device is already linked to too many accounts",
      403
    );
  }
}

export async function upsertDevice(
  client: DbClient,
  userId: string,
  fingerprintHash: string
): Promise<{ id: string; trusted: boolean }> {
  const result = await client.query(
    `INSERT INTO user_devices (user_id, fingerprint_hash, trusted, last_seen_at)
     VALUES ($1, $2, false, now())
     ON CONFLICT (user_id, fingerprint_hash)
     DO UPDATE SET last_seen_at = now()
     RETURNING id, trusted`,
    [userId, fingerprintHash]
  );
  return {
    id: result.rows[0].id as string,
    trusted: Boolean(result.rows[0].trusted)
  };
}

export async function listDevices(
  pool: DbPool,
  userId: string,
  currentDeviceId?: string | null
): Promise<DeviceRow[]> {
  const result = await pool.query(
    `SELECT id, trusted, last_seen_at
     FROM casino.user_devices
     WHERE user_id = $1
     ORDER BY last_seen_at DESC`,
    [userId]
  );
  return result.rows.map((row) => ({
    id: row.id as string,
    trusted: Boolean(row.trusted),
    lastSeenAt: new Date(row.last_seen_at as string).toISOString(),
    current: currentDeviceId === row.id
  }));
}

export async function trustCurrentDevice(
  pool: DbPool,
  userId: string,
  sessionId: string,
  fingerprintHash: string
): Promise<{ trusted: true; deviceId: string }> {
  const session = await pool.query(
    `SELECT s.device_id, d.fingerprint_hash
     FROM casino.sessions s
     JOIN casino.user_devices d ON d.id = s.device_id
     WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL`,
    [sessionId, userId]
  );
  if (session.rowCount !== 1) {
    throw new AuthError("SESSION_REVOKED", "Session is revoked or expired", 401);
  }
  if (session.rows[0].fingerprint_hash !== fingerprintHash) {
    throw new AuthError("DEVICE_MISMATCH", "Fingerprint does not match the current session", 403);
  }
  await pool.query(
    `UPDATE casino.user_devices
     SET trusted = true, last_seen_at = now()
     WHERE id = $1 AND user_id = $2`,
    [session.rows[0].device_id, userId]
  );
  return { trusted: true, deviceId: session.rows[0].device_id as string };
}
