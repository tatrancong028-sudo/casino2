import { createRedis, type RedisClient } from "@casino/shared";

let clientPromise: Promise<RedisClient> | null = null;

export async function getAccountRedis(): Promise<RedisClient> {
  clientPromise ??= createRedis();
  return clientPromise;
}

export async function closeAccountRedis(): Promise<void> {
  if (!clientPromise) return;
  const client = await clientPromise;
  clientPromise = null;
  if (client.isOpen) await client.quit();
}
