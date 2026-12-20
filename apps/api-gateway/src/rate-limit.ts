import { randomUUID } from "node:crypto";
import type { RedisClient } from "@casino/shared";

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  return {0, count}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, count + 1}
`;

export type RateLimitScope = "ip" | "user" | "fingerprint";

export type RateLimitResult = {
  allowed: boolean;
  scope?: RateLimitScope;
  remaining?: number;
};

function windowMs(): number {
  return Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000);
}

function limitFor(scope: RateLimitScope, authRoute: boolean): number {
  if (authRoute) {
    if (scope === "ip") return Number(process.env.AUTH_RATE_LIMIT_IP ?? process.env.RATE_LIMIT_IP ?? 30);
    if (scope === "user") return Number(process.env.AUTH_RATE_LIMIT_USER ?? process.env.RATE_LIMIT_USER ?? 20);
    return Number(process.env.AUTH_RATE_LIMIT_FINGERPRINT ?? process.env.RATE_LIMIT_FINGERPRINT ?? 20);
  }
  if (scope === "ip") return Number(process.env.RATE_LIMIT_IP ?? 120);
  if (scope === "user") return Number(process.env.RATE_LIMIT_USER ?? 60);
  return Number(process.env.RATE_LIMIT_FINGERPRINT ?? 60);
}

async function hit(
  redis: RedisClient,
  scope: RateLimitScope,
  identity: string,
  authRoute: boolean
): Promise<RateLimitResult> {
  const window = windowMs();
  const limit = limitFor(scope, authRoute);
  const now = Date.now();
  const key = `rl:${authRoute ? "auth:" : ""}${scope}:${identity}`;
  const raw = (await redis.eval(SLIDING_WINDOW_LUA, {
    keys: [key],
    arguments: [String(now), String(window), String(limit), `${now}:${randomUUID()}`]
  })) as [number, number];
  const allowed = Number(raw[0]) === 1;
  return {
    allowed,
    scope: allowed ? undefined : scope,
    remaining: Math.max(0, limit - Number(raw[1]))
  };
}

export async function enforceRateLimit(
  redis: RedisClient,
  input: {
    ip?: string;
    userId?: string;
    fingerprint?: string;
    authRoute: boolean;
  }
): Promise<RateLimitResult> {
  if (input.ip) {
    const ipResult = await hit(redis, "ip", input.ip, input.authRoute);
    if (!ipResult.allowed) return ipResult;
  }
  if (input.fingerprint) {
    const fingerprintResult = await hit(redis, "fingerprint", input.fingerprint, input.authRoute);
    if (!fingerprintResult.allowed) return fingerprintResult;
  }
  if (input.userId) {
    const userResult = await hit(redis, "user", input.userId, input.authRoute);
    if (!userResult.allowed) return userResult;
  }
  return { allowed: true };
}
