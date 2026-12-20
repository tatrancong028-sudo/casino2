import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { requireEnv } from "@casino/shared";

export type AccessClaims = {
  sub: string;
  sid: string;
};

function secretKey() {
  return new TextEncoder().encode(requireEnv("JWT_SECRET", "dev-only-change-me-use-32-chars-min"));
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newRefreshToken(): string {
  return randomBytes(32).toString("hex");
}

export function accessTtlSeconds(): number {
  return Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900);
}

export function refreshTtlSeconds(): number {
  return Number(process.env.REFRESH_TTL_SECONDS ?? 60 * 60 * 24 * 30);
}

export async function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ sid: claims.sid })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${accessTtlSeconds()}s`)
    .sign(secretKey());
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, secretKey());
  if (!payload.sub || typeof payload.sid !== "string") {
    throw new Error("Invalid access token");
  }
  return { sub: payload.sub, sid: payload.sid };
}
