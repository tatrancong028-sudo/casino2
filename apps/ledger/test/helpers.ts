import { randomUUID } from "node:crypto";
import pg from "pg";
import type { DbPool } from "@casino/shared";
import { ensureUserAccounts, grant } from "../src/index.js";

export function createTestPool(max = 10): DbPool {
  return new pg.Pool({
    connectionString:
      process.env.DIRECT_DATABASE_URL ??
      process.env.DATABASE_URL ??
      "postgres://casino:casino@localhost:5432/casino",
    max
  });
}

export async function createFundedUser(pool: DbPool, amount = 1000): Promise<string> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const inserted = await pool.query(
    `INSERT INTO casino.users (username, email, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`u_${suffix}`, `${suffix}@example.test`, `u_${suffix}`]
  );
  const userId = inserted.rows[0].id as string;
  await pool.query(
    `INSERT INTO casino.user_credentials (user_id, password_hash, password_algo)
     VALUES ($1, 'x', 'argon2id')`,
    [userId]
  );
  await ensureUserAccounts(pool, userId);
  await grant(pool, {
    idempotencyKey: `test:grant:${userId}`,
    userId,
    amount,
    businessRef: `test-grant:${userId}`,
    actor: "test"
  });
  return userId;
}
