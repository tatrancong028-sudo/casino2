import { FINGERPRINT_KEY, PENDING_OTP_KEY, SESSION_KEY, randomFingerprint } from "./storage.js";
import type { AuthSession, KeyValueStore, PublicUser, TwoFactorChallenge } from "./types.js";

export type PendingOtp = TwoFactorChallenge & { nextPath: string };

export function readSession(store: KeyValueStore): AuthSession | null {
  const raw = store.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSession(store: KeyValueStore, session: AuthSession): void {
  store.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(store: KeyValueStore): void {
  store.removeItem(SESSION_KEY);
}

export function toStoredSession(
  payload: Omit<AuthSession, "expiresAt"> & { expiresAt?: number },
  now = Date.now()
): AuthSession {
  const expiresIn = Number(payload.expiresIn ?? 900);
  return {
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    tokenType: "Bearer",
    expiresIn,
    expiresAt: payload.expiresAt ?? now + expiresIn * 1000,
    user: payload.user,
    wallet: payload.wallet,
    device: payload.device
  };
}

export function getOrCreateFingerprint(store: KeyValueStore): string {
  const existing = store.getItem(FINGERPRINT_KEY);
  if (existing && existing.length >= 8) return existing;
  const created = randomFingerprint();
  store.setItem(FINGERPRINT_KEY, created);
  return created;
}

export function readPendingOtp(store: KeyValueStore): PendingOtp | null {
  const raw = store.getItem(PENDING_OTP_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingOtp;
  } catch {
    return null;
  }
}

export function writePendingOtp(store: KeyValueStore, pending: PendingOtp): void {
  store.setItem(PENDING_OTP_KEY, JSON.stringify(pending));
}

export function clearPendingOtp(store: KeyValueStore): void {
  store.removeItem(PENDING_OTP_KEY);
}

export function sessionUser(store: KeyValueStore): PublicUser | null {
  return readSession(store)?.user ?? null;
}

export function hasRefreshableSession(store: KeyValueStore): boolean {
  const session = readSession(store);
  return Boolean(session?.refreshToken);
}
