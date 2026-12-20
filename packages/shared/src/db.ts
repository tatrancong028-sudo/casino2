import pg from "pg";

const { Pool } = pg;

export type DbPool = pg.Pool;
export type DbClient = pg.PoolClient;

export function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
}

export function createPool(connectionString = requireEnv("DATABASE_URL", "postgres://casino:casino@localhost:5432/casino")): DbPool {
  return new Pool({
    connectionString,
    max: 10
  });
}

export async function withTransaction<T>(pool: DbPool, fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path TO casino, public");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Connection may already be closed.
    }
    throw error;
  } finally {
    client.release();
  }
}

export function asBigInt(value: string | number | bigint): bigint {
  return BigInt(value);
}

export function assertPositiveInteger(value: unknown, field = "amount"): bigint {
  if (typeof value === "bigint") {
    if (value <= 0n) throw new Error(`${field} must be a positive integer`);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`${field} must be a positive integer`);
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) {
    return BigInt(value);
  }
  throw new Error(`${field} must be a positive integer`);
}
