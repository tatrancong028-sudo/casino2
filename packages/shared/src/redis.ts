import { createClient, type RedisClientType } from "redis";
import { requireEnv } from "./db.js";

export type RedisClient = RedisClientType;

export async function createRedis(
  url = requireEnv("REDIS_URL", "redis://localhost:6379")
): Promise<RedisClient> {
  const client = createClient({ url });
  await client.connect();
  return client as RedisClient;
}
