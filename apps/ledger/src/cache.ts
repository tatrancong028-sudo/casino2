import { createClient, type RedisClientType } from "redis";
import type { WalletSnapshot } from "./engine.js";

export const WALLET_CACHE_PREFIX = "casino:wallet:";
export const RECON_ALERT_CHANNEL = "casino:ledger:recon-alert";
export const RECON_LAST_KEY = "casino:ledger:recon:last";

let clientPromise: Promise<RedisClientType | null> | null = null;

export function walletCacheKey(userId: string): string {
  return `${WALLET_CACHE_PREFIX}${userId}`;
}

export async function getRedis(): Promise<RedisClientType | null> {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (!clientPromise) {
    clientPromise = (async () => {
      try {
        const client = createClient({ url }) as RedisClientType;
        client.on("error", () => {
          // Cache and alerts must not crash ledger writes.
        });
        await client.connect();
        return client;
      } catch {
        clientPromise = null;
        return null;
      }
    })();
  }
  return clientPromise;
}

export async function cacheWalletSnapshot(wallet: WalletSnapshot): Promise<void> {
  try {
    const redis = await getRedis();
    if (!redis) return;
    await redis.set(
      walletCacheKey(wallet.userId),
      JSON.stringify({
        available: wallet.available,
        locked: wallet.locked,
        version: wallet.version
      })
    );
  } catch {
    // PostgreSQL remains the source of truth.
  }
}

export async function readWalletCache(
  userId: string
): Promise<{ available: string; locked: string; version: string } | null> {
  try {
    const redis = await getRedis();
    if (!redis) return null;
    const raw = await redis.get(walletCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { available?: unknown; locked?: unknown; version?: unknown };
    if (
      typeof parsed.available !== "string" ||
      typeof parsed.locked !== "string" ||
      typeof parsed.version !== "string"
    ) {
      return {
        available: String(parsed.available ?? ""),
        locked: String(parsed.locked ?? ""),
        version: String(parsed.version ?? "")
      };
    }
    return { available: parsed.available, locked: parsed.locked, version: parsed.version };
  } catch {
    return null;
  }
}

export async function publishReconAlert(payload: unknown): Promise<void> {
  try {
    const redis = await getRedis();
    if (!redis) return;
    const body = JSON.stringify(payload);
    await redis.set(RECON_LAST_KEY, body);
    await redis.publish(RECON_ALERT_CHANNEL, body);
  } catch {
    // Alert transport failure is logged by the recon job.
  }
}

export async function closeRedis(): Promise<void> {
  if (!clientPromise) return;
  const pending = clientPromise;
  clientPromise = null;
  try {
    const client = await pending;
    if (client?.isOpen) await client.quit();
  } catch {
    // Ignore shutdown errors.
  }
}
