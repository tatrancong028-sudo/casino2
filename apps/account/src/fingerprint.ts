import { createHash } from "node:crypto";
import { AuthError } from "./errors.js";

const FINGERPRINT_MIN = 8;
const FINGERPRINT_MAX = 256;

export function hashFingerprint(raw: string): string {
  return createHash("sha256").update(raw.trim()).digest("hex");
}

export function requireFingerprint(raw: string | undefined): string {
  const value = raw?.trim() ?? "";
  if (!value) {
    throw new AuthError("FINGERPRINT_REQUIRED", "Device fingerprint is required");
  }
  if (value.length < FINGERPRINT_MIN || value.length > FINGERPRINT_MAX) {
    throw new AuthError("FINGERPRINT_INVALID", "Device fingerprint format is invalid");
  }
  return hashFingerprint(value);
}

export function maxAccountsPerFingerprint(): number {
  return Number(process.env.MAX_ACCOUNTS_PER_FINGERPRINT ?? 3);
}
