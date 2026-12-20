import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { LedgerError } from "./errors.js";

export type AdjustDirection = "credit" | "debit";

export type AdminAdjustCommand = {
  idempotencyKey: string;
  userId: string;
  direction: AdjustDirection;
  amount: unknown;
  businessRef: string;
  actor: string;
};

export type WalletSnapshot = {
  userId: string;
  available: string;
  locked: string;
  version: string;
};

export type AdminAdjustResult = {
  journalId: string;
  journalCreatedAt: string;
  operation: "ADMIN_ADJUST";
  businessRef: string;
  replayed: boolean;
  direction: AdjustDirection;
  amount: string;
  wallet: WalletSnapshot;
};

type AccountRow = {
  id: string;
  account_type: string;
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function requireKey(key: string | undefined): string {
  if (!key || key.trim() === "") {
    throw new LedgerError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency key is required");
  }
  if (key.length > 128) {
    throw new LedgerError("IDEMPOTENCY_KEY_INVALID", "Idempotency key is too long");
  }
  return key;
}

function parseAmount(value: unknown): bigint {
  if (typeof value === "bigint") {
    if (value <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", "amount must be a positive integer");
    }
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new LedgerError("INVALID_AMOUNT", "amount must be a positive integer");
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) {
    return BigInt(value);
  }
  throw new LedgerError("INVALID_AMOUNT", "amount must be a positive integer");
}

function walletFromRow(row: {
  user_id: string;
  available_balance: string;
  locked_balance: string;
  version: string;
}): WalletSnapshot {
  return {
    userId: row.user_id,
    available: row.available_balance,
    locked: row.locked_balance,
    version: row.version
  };
}

async function withCasinoTx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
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
      // The connection is released below even if rollback fails.
    }
    throw error;
  } finally {
    client.release();
  }
}

async function readWallet(client: PoolClient, userId: string): Promise<WalletSnapshot> {
  const result = await client.query<{
    user_id: string;
    available_balance: string;
    locked_balance: string;
    version: string;
  }>(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
       FROM wallets WHERE user_id = $1`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) {
    throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
  }
  return walletFromRow(row);
}

/**
 * Posts ADMIN_ADJUST on the existing CORE-T02 ledger tables.
 * CORE-T14 lock/settle engine is not on this branch; this function does not
 * introduce a second balance store. Wallet rows stay a cache of AVAILABLE/LOCKED.
 */
export async function adminAdjust(pool: Pool, command: AdminAdjustCommand): Promise<AdminAdjustResult> {
  const idempotencyKey = requireKey(command.idempotencyKey);
  if (command.direction !== "credit" && command.direction !== "debit") {
    throw new LedgerError("INVALID_DIRECTION", "direction must be credit or debit");
  }
  const amount = parseAmount(command.amount);
  if (!command.userId) {
    throw new LedgerError("USER_REQUIRED", "userId is required");
  }
  if (!command.businessRef || command.businessRef.length > 128) {
    throw new LedgerError("BUSINESS_REF_INVALID", "businessRef is required and at most 128 characters");
  }
  if (!command.actor || command.actor.length > 64) {
    throw new LedgerError("ACTOR_INVALID", "actor is required and at most 64 characters");
  }

  const payloadHash = sha256(
    JSON.stringify({
      operation: "ADMIN_ADJUST",
      userId: command.userId,
      direction: command.direction,
      amount: amount.toString(),
      businessRef: command.businessRef
    })
  );

  const run = () =>
    withCasinoTx(pool, async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [idempotencyKey]);

      const existing = await client.query<{
        payload_hash: string;
        journal_id: string;
        journal_created_at: string;
        operation: string;
        business_ref: string;
      }>(
        `SELECT i.payload_hash, i.journal_id, i.journal_created_at::text,
                j.operation, j.business_ref
           FROM ledger_idempotency i
           JOIN ledger_journals j
             ON j.id = i.journal_id AND j.created_at = i.journal_created_at
          WHERE i.idempotency_key = $1`,
        [idempotencyKey]
      );
      if (existing.rowCount === 1) {
        const row = existing.rows[0]!;
        if (row.payload_hash !== payloadHash) {
          throw new LedgerError(
            "IDEMPOTENCY_CONFLICT",
            "Idempotency key was reused with a different payload",
            409
          );
        }
        return {
          journalId: row.journal_id,
          journalCreatedAt: row.journal_created_at,
          operation: "ADMIN_ADJUST" as const,
          businessRef: row.business_ref,
          replayed: true,
          direction: command.direction,
          amount: amount.toString(),
          wallet: await readWallet(client, command.userId)
        };
      }

      const user = await client.query<{ id: string }>(`SELECT id FROM users WHERE id = $1`, [
        command.userId
      ]);
      if (user.rowCount !== 1) {
        throw new LedgerError("USER_NOT_FOUND", "User not found", 404);
      }

      await client.query(
        `INSERT INTO wallets (user_id, available_balance, locked_balance)
         VALUES ($1, 0, 0)
         ON CONFLICT (user_id) DO NOTHING`,
        [command.userId]
      );
      for (const accountType of ["AVAILABLE", "LOCKED"] as const) {
        const found = await client.query(
          `SELECT id FROM ledger_accounts WHERE owner_user_id = $1 AND account_type = $2`,
          [command.userId, accountType]
        );
        if (found.rowCount === 0) {
          await client.query(
            `INSERT INTO ledger_accounts (account_type, owner_user_id) VALUES ($1, $2)`,
            [accountType, command.userId]
          );
        }
      }

      const playerAccounts = await client.query<AccountRow>(
        `SELECT id, account_type
           FROM ledger_accounts
          WHERE owner_user_id = $1 AND account_type IN ('AVAILABLE', 'LOCKED')`,
        [command.userId]
      );
      const availableAccount = playerAccounts.rows.find((row) => row.account_type === "AVAILABLE");
      const lockedAccount = playerAccounts.rows.find((row) => row.account_type === "LOCKED");
      if (!availableAccount || !lockedAccount) {
        throw new LedgerError("ACCOUNT_NOT_FOUND", "Player ledger accounts not found", 404);
      }

      const issuance = await client.query<AccountRow>(
        `SELECT id, account_type
           FROM ledger_accounts
          WHERE account_type = 'ISSUANCE' AND owner_user_id IS NULL AND pool_code IS NULL`
      );
      const issuanceAccount = issuance.rows[0];
      if (!issuanceAccount) {
        throw new LedgerError("ACCOUNT_NOT_FOUND", "ISSUANCE account not found", 500);
      }

      const accountIds = [availableAccount.id, lockedAccount.id, issuanceAccount.id].sort();
      await client.query(
        `SELECT id FROM ledger_accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [accountIds]
      );

      const walletLock = await client.query<{
        user_id: string;
        available_balance: string;
        locked_balance: string;
        version: string;
      }>(
        `SELECT user_id, available_balance::text, locked_balance::text, version::text
           FROM wallets WHERE user_id = $1 FOR UPDATE`,
        [command.userId]
      );
      const walletRow = walletLock.rows[0];
      if (!walletRow) {
        throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
      }

      const currentAvailable = BigInt(walletRow.available_balance);
      const currentLocked = BigInt(walletRow.locked_balance);
      const nextAvailable =
        command.direction === "credit" ? currentAvailable + amount : currentAvailable - amount;
      if (nextAvailable < 0n) {
        throw new LedgerError("INSUFFICIENT_FUNDS", "Available balance cannot go negative");
      }

      const debitAccount = command.direction === "credit" ? issuanceAccount.id : availableAccount.id;
      const creditAccount = command.direction === "credit" ? availableAccount.id : issuanceAccount.id;

      const journal = await client.query<{ id: string; created_at: string }>(
        `INSERT INTO ledger_journals (operation, business_ref, payload_hash, actor)
         VALUES ('ADMIN_ADJUST', $1, $2, $3)
         RETURNING id, created_at::text AS created_at`,
        [command.businessRef, payloadHash, command.actor]
      );
      const journalRow = journal.rows[0];
      if (!journalRow) {
        throw new LedgerError("JOURNAL_WRITE_FAILED", "Ledger journal insert returned no row", 500);
      }

      await client.query(
        `INSERT INTO ledger_entries (created_at, journal_id, account_id, side, amount)
         VALUES ($1::timestamptz, $2, $3, 'debit', $4), ($1::timestamptz, $2, $5, 'credit', $4)`,
        [journalRow.created_at, journalRow.id, debitAccount, amount.toString(), creditAccount]
      );

      await client.query(
        `UPDATE wallets
            SET available_balance = $2,
                locked_balance = $3,
                version = version + 1,
                updated_at = now()
          WHERE user_id = $1`,
        [command.userId, nextAvailable.toString(), currentLocked.toString()]
      );

      try {
        await client.query(
          `INSERT INTO ledger_idempotency (idempotency_key, payload_hash, journal_id, journal_created_at)
           VALUES ($1, $2, $3, $4::timestamptz)`,
          [idempotencyKey, payloadHash, journalRow.id, journalRow.created_at]
        );
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
        if (code === "23505") {
          throw new LedgerError("IDEMPOTENCY_RACE", "Idempotency key already committed", 409);
        }
        throw error;
      }

      return {
        journalId: journalRow.id,
        journalCreatedAt: journalRow.created_at,
        operation: "ADMIN_ADJUST" as const,
        businessRef: command.businessRef,
        replayed: false,
        direction: command.direction,
        amount: amount.toString(),
        wallet: await readWallet(client, command.userId)
      };
    });

  try {
    return await run();
  } catch (error) {
    if (error instanceof LedgerError && error.code === "IDEMPOTENCY_RACE") {
      return withCasinoTx(pool, async (client) => {
        const existing = await client.query<{
          payload_hash: string;
          journal_id: string;
          journal_created_at: string;
          business_ref: string;
        }>(
          `SELECT i.payload_hash, i.journal_id, i.journal_created_at::text, j.business_ref
             FROM ledger_idempotency i
             JOIN ledger_journals j
               ON j.id = i.journal_id AND j.created_at = i.journal_created_at
            WHERE i.idempotency_key = $1`,
          [idempotencyKey]
        );
        const row = existing.rows[0];
        if (!row || row.payload_hash !== payloadHash) {
          throw new LedgerError("IDEMPOTENCY_CONFLICT", "Idempotency replay failed", 409);
        }
        return {
          journalId: row.journal_id,
          journalCreatedAt: row.journal_created_at,
          operation: "ADMIN_ADJUST" as const,
          businessRef: row.business_ref,
          replayed: true,
          direction: command.direction,
          amount: amount.toString(),
          wallet: await readWallet(client, command.userId)
        };
      });
    }
    throw error;
  }
}
