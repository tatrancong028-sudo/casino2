import { readFile } from "node:fs/promises";

const text = await readFile("docker-compose.yml", "utf8");
const required = [
  "postgres:",
  "redis:",
  "pgbouncer:",
  "postgres:16",
  "redis:7",
  "edoburu/pgbouncer",
  "POOL_MODE: session",
  "healthcheck:",
  "6432"
];
const missing = required.filter((token) => !text.includes(token));

const redisConf = await readFile("db/redis/redis.conf", "utf8");
const redisRequired = ["appendonly yes", "appendfsync everysec", "save 900 1"];
for (const token of redisRequired) {
  if (!redisConf.includes(token)) missing.push(`db/redis/redis.conf:${token}`);
}

const pgbouncerConf = await readFile("db/pgbouncer/pgbouncer.ini", "utf8");
const pgbouncerRequired = ["pool_mode = session", "default_pool_size = 20"];
for (const token of pgbouncerRequired) {
  if (!pgbouncerConf.includes(token)) missing.push(`db/pgbouncer/pgbouncer.ini:${token}`);
}

if (missing.length > 0) {
  console.error("Compose/infra check failed:");
  for (const token of missing) console.error(`- ${token}`);
  process.exit(1);
}

console.log("Compose file check passed.");
