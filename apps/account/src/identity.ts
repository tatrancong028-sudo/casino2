import { AuthError } from "./errors.js";

const USERNAME_RE = /^[a-z0-9_]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9]{8,15}$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizePhone(value: string): string {
  return value.trim().replace(/[\s()-]/g, "");
}

export function assertUsername(username: string) {
  if (!USERNAME_RE.test(username)) {
    throw new AuthError("INVALID_USERNAME", "Username must be 3-32 chars: a-z, 0-9, underscore");
  }
}

export function assertEmail(email: string) {
  if (!EMAIL_RE.test(email)) {
    throw new AuthError("INVALID_EMAIL", "Email format is invalid");
  }
}

export function assertPhone(phone: string) {
  if (!PHONE_RE.test(phone)) {
    throw new AuthError("INVALID_PHONE", "Phone format is invalid");
  }
}

export function assertPassword(password: string) {
  if (password.length < 8) {
    throw new AuthError("INVALID_PASSWORD", "Password must be at least 8 characters");
  }
}

export type LoginIdentifier =
  | { kind: "email"; value: string }
  | { kind: "phone"; value: string }
  | { kind: "username"; value: string };

export function usernameCandidateFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "user";
  let slug = local.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  if (slug.length < 3) slug = `u_${slug || "mail"}`;
  return slug.slice(0, 24);
}

export function usernameCandidateFromPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "") || "000";
  return `p${digits}`.slice(0, 24);
}

export function withUsernameSuffix(base: string, suffix: string): string {
  const trimmed = base.slice(0, Math.max(3, 32 - suffix.length));
  const candidate = `${trimmed}${suffix}`.slice(0, 32);
  return USERNAME_RE.test(candidate) ? candidate : `u${suffix}`.slice(0, 32);
}

export function parseLoginIdentifier(raw: string): LoginIdentifier {
  const value = raw.trim();
  if (!value) {
    throw new AuthError("INVALID_IDENTIFIER", "Username, email, or phone is required");
  }
  if (value.includes("@")) {
    const email = normalizeEmail(value);
    assertEmail(email);
    return { kind: "email", value: email };
  }
  const phone = normalizePhone(value);
  if (PHONE_RE.test(phone) && /[0-9]/.test(value) && !/[a-z_]/i.test(value.replace(/[\s()+-]/g, ""))) {
    return { kind: "phone", value: phone };
  }
  const username = normalizeUsername(value);
  assertUsername(username);
  return { kind: "username", value: username };
}
