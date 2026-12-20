import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { AuthError } from "./errors.js";
import { getAccountRedis } from "./redis.js";

export type OtpPurpose = "login" | "enable_2fa" | "disable_2fa";

export type OtpChallenge = {
  challengeId: string;
  userId: string;
  purpose: OtpPurpose;
  destination: string;
  fingerprintHash: string;
  ip?: string;
  userAgent?: string;
};

export type OtpSender = {
  send(input: { userId: string; destination: string; code: string; purpose: OtpPurpose }): Promise<void>;
};

const devCodes = new Map<string, string>();

export class DevOtpSender implements OtpSender {
  async send(input: { userId: string; destination: string; code: string; purpose: OtpPurpose }): Promise<void> {
    console.log(
      `[dev-otp] purpose=${input.purpose} user=${input.userId} dest=${input.destination} code=${input.code}`
    );
  }
}

export function peekDevOtp(challengeId: string): string | undefined {
  return devCodes.get(challengeId);
}

function otpSender(): OtpSender {
  return new DevOtpSender();
}

export function otpTtlSeconds(): number {
  return Number(process.env.OTP_TTL_SECONDS ?? 300);
}

export function otpMaxAttempts(): number {
  return Number(process.env.OTP_MAX_ATTEMPTS ?? 5);
}

export function otpLockSeconds(): number {
  return Number(process.env.OTP_LOCK_SECONDS ?? 900);
}

function hashOtp(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function newOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function challengeKey(challengeId: string): string {
  return `otp:challenge:${challengeId}`;
}

function lockKey(userId: string, purpose: OtpPurpose): string {
  return `otp:lock:${userId}:${purpose}`;
}

export function maskDestination(email: string | null, phone: string | null): string {
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    return `${digits.slice(0, 2)}****${digits.slice(-3)}`;
  }
  if (email) {
    const [local, domain] = email.split("@");
    const visible = (local ?? "").slice(0, 1);
    return `${visible}***@${domain ?? "hidden"}`;
  }
  return "account";
}

export async function assertOtpNotLocked(userId: string, purpose: OtpPurpose): Promise<void> {
  const redis = await getAccountRedis();
  const locked = await redis.get(lockKey(userId, purpose));
  if (locked) {
    throw new AuthError("OTP_LOCKED", "OTP verification is locked. Try again later.", 423);
  }
}

export async function createOtpChallenge(input: {
  userId: string;
  purpose: OtpPurpose;
  destination: string;
  fingerprintHash: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ challengeId: string; destination: string }> {
  await assertOtpNotLocked(input.userId, input.purpose);
  const redis = await getAccountRedis();
  const challengeId = randomBytes(16).toString("hex");
  const code = newOtpCode();
  const ttl = otpTtlSeconds();
  await redis.hSet(challengeKey(challengeId), {
    userId: input.userId,
    purpose: input.purpose,
    destination: input.destination,
    fingerprintHash: input.fingerprintHash,
    ip: input.ip ?? "",
    userAgent: input.userAgent ?? "",
    codeHash: hashOtp(code),
    attempts: "0"
  });
  await redis.expire(challengeKey(challengeId), ttl);
  if ((process.env.OTP_SENDER ?? "dev") === "dev") {
    devCodes.set(challengeId, code);
  }
  await otpSender().send({
    userId: input.userId,
    destination: input.destination,
    code,
    purpose: input.purpose
  });
  return { challengeId, destination: input.destination };
}

export async function loadOtpChallenge(challengeId: string): Promise<OtpChallenge> {
  const redis = await getAccountRedis();
  const row = await redis.hGetAll(challengeKey(challengeId));
  if (!row.userId || !row.purpose || !row.codeHash) {
    throw new AuthError("OTP_EXPIRED", "OTP challenge is missing or expired", 401);
  }
  return {
    challengeId,
    userId: row.userId,
    purpose: row.purpose as OtpPurpose,
    destination: row.destination ?? "account",
    fingerprintHash: row.fingerprintHash ?? "",
    ip: row.ip || undefined,
    userAgent: row.userAgent || undefined
  };
}

export async function verifyOtpChallenge(challengeId: string, code: string): Promise<OtpChallenge> {
  const challenge = await loadOtpChallenge(challengeId);
  await assertOtpNotLocked(challenge.userId, challenge.purpose);
  const redis = await getAccountRedis();
  const stored = await redis.hGet(challengeKey(challengeId), "codeHash");
  if (!stored) {
    throw new AuthError("OTP_EXPIRED", "OTP challenge is missing or expired", 401);
  }
  const submitted = hashOtp((code ?? "").trim());
  if (!hashesEqual(stored, submitted)) {
    const attempts = await redis.hIncrBy(challengeKey(challengeId), "attempts", 1);
    if (attempts >= otpMaxAttempts()) {
      await redis.set(lockKey(challenge.userId, challenge.purpose), "1", { EX: otpLockSeconds() });
      await redis.del(challengeKey(challengeId));
      throw new AuthError("OTP_LOCKED", "OTP verification is locked. Try again later.", 423);
    }
    throw new AuthError("OTP_INVALID", "OTP code is incorrect", 401);
  }
  await redis.del(challengeKey(challengeId));
  devCodes.delete(challengeId);
  return challenge;
}

export async function resendOtpChallenge(challengeId: string): Promise<{ challengeId: string; destination: string }> {
  const challenge = await loadOtpChallenge(challengeId);
  return createOtpChallenge({
    userId: challenge.userId,
    purpose: challenge.purpose,
    destination: challenge.destination,
    fingerprintHash: challenge.fingerprintHash,
    ip: challenge.ip,
    userAgent: challenge.userAgent
  });
}
