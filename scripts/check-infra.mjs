import { createClient } from "redis";
import pg from "pg";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const databaseUrl =
  process.env.DIRECT_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgres://casino:casino@localhost:5432/casino";
const poolerUrl = process.env.PGBOUNCER_URL ?? "postgres://casino:casino@localhost:6432/casino";

const redis = createClient({ url: redisUrl });
await redis.connect();
const pong = await redis.ping();
if (pong !== "PONG") throw new Error("Redis ping failed");

const appendonly = await redis.configGet("appendonly");
if (appendonly.appendonly !== "yes") {
  throw new Error(`Redis appendonly is ${appendonly.appendonly}`);
}

const sub = redis.duplicate();
await sub.connect();
const received = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Pub/Sub timeout")), 3000);
  void sub.subscribe("ws:lobby", (message) => {
    clearTimeout(timer);
    resolve(message);
  });
});
await redis.publish("ws:lobby", "infra-ping");
const message = await received;
if (message !== "infra-ping") throw new Error("Pub/Sub payload mismatch");
await sub.unsubscribe("ws:lobby");
await sub.quit();
await redis.quit();

const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();
const maxConnections = await db.query("SHOW max_connections");
await db.end();

let pooled = "skipped";
try {
  const pooler = new pg.Client({ connectionString: poolerUrl });
  await pooler.connect();
  const one = await pooler.query("SELECT 1 AS ok");
  pooled = String(one.rows[0].ok);
  await pooler.end();
} catch (error) {
  pooled = `unavailable: ${error instanceof Error ? error.message : "error"}`;
}

console.log(
  JSON.stringify({
    redis: "ok",
    appendonly: appendonly.appendonly,
    pubsub: message,
    postgresMaxConnections: maxConnections.rows[0].max_connections,
    pgbouncer: pooled
  })
);
