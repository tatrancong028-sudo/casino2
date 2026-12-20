import { createHash } from "node:crypto";
import {
  asBigInt,
  assertPositiveInteger,
  withTransaction,
  type DbClient,
  type DbPool
} from "@casino/shared";
import { cacheWalletSnapshot } from "./cache.js";
import { LedgerError } from "./errors.js";

export type LedgerSide = "debit" | "credit";

export type LedgerOperation =
  | "GRANT"
  | "LOCK"
  | "REFUND"
  | "SETTLE_LOSS"
  | "SETTLE_WIN";

export type WalletSnapshot = {
  userId: string;
  available: string;
  locked: string;
  version: string;
};

export type JournalResult = {
  journalId: string;
  journalCreatedAt: string;
  operation: LedgerOperation;
  businessRef: string;
  replayed: boolean;
  wallet: WalletSnapshot;
};

type AccountRow = {
  id: string;
  account_type: string;
  owner_user_id: string | null;
};

type Posting = {
  accountId: string;
  side: LedgerSide;
  amount: bigint;
};

type CommandBase = {
  idempotencyKey: string;
  userId: string;
  businessRef: string;
  actor: string;
};

export type GrantCommand = CommandBase & { amount: unknown };
export type LockCommand = CommandBase & { amount: unknown };
export type RefundCommand = CommandBase & { amount: unknown };
export type SettleLossCommand = CommandBase & { amount: unknown };
export type SettleWinCommand = CommandBase & { stake: unknown; payout: unknown };

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashLedgerPayload(payload: Record<string, string>): string {
  return sha256(JSON.stringify(payload));
}

export function requireKey(key: string | undefined): string {
  if (!key || key.trim() === "") {
    throw new LedgerError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency key is required");
  }
  if (key.length > 128) {
    throw new LedgerError("IDEMPOTENCY_KEY_INVALID", "Idempotency key is too long");
  }
  return key;
}

export function parseAmount(value: unknown, field = "amount"): bigint {
  try {
    return assertPositiveInteger(value, field);
  } catch {
    throw new LedgerError("INVALID_AMOUNT", `${field} must be a positive integer`);
  }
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

async function readWallet(client: DbClient, userId: string): Promise<WalletSnapshot> {
  const result = await client.query(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
     FROM wallets WHERE user_id = $1`,
    [userId]
  );
  if (result.rowCount !== 1) {
    throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
  }
  return walletFromRow(result.rows[0]);
}

export async function replayIfPresent(
  client: DbClient,
  idempotencyKey: string,
  payloadHash: string,
  userId: string
): Promise<JournalResult | null> {
  const existing = await client.query(
    `SELECT i.payload_hash, i.journal_id, i.journal_created_at,
            j.operation, j.business_ref
     FROM ledger_idempotency i
     JOIN ledger_journals j
       ON j.id = i.journal_id AND j.created_at = i.journal_created_at
     WHERE i.idempotency_key = $1`,
    [idempotencyKey]
  );
  if (existing.rowCount !== 1) return null;
  const row = existing.rows[0];
  if (row.payload_hash !== payloadHash) {
    throw new LedgerError(
      "IDEMPOTENCY_CONFLICT",
      "Idempotency key was reused with a different payload",
      409
    );
  }
  return {
    journalId: row.journal_id,
    journalCreatedAt: String(row.journal_created_at),
    operation: row.operation,
    businessRef: row.business_ref,
    replayed: true,
    wallet: await readWallet(client, userId)
  };
}

async function lockAccounts(client: DbClient, accountIds: string[]): Promise<AccountRow[]> {
  const unique = [...new Set(accountIds)].sort();
  const result = await client.query<AccountRow>(
    `SELECT id, account_type, owner_user_id
     FROM ledger_accounts
     WHERE id = ANY($1::uuid[])
     ORDER BY id
     FOR UPDATE`,
    [unique]
  );
  if (result.rowCount !== unique.length) {
    throw new LedgerError("ACCOUNT_NOT_FOUND", "Ledger account not found", 404);
  }
  return result.rows;
}

async function lockWallet(client: DbClient, userId: string) {
  const result = await client.query(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
     FROM wallets WHERE user_id = $1 FOR UPDATE`,
    [userId]
  );
  if (result.rowCount !== 1) {
    throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
  }
  return result.rows[0] as {
    user_id: string;
    available_balance: string;
    locked_balance: string;
    version: string;
  };
}

async function userStatus(client: DbClient, userId: string): Promise<string> {
  const result = await client.query(`SELECT status FROM users WHERE id = $1`, [userId]);
  if (result.rowCount !== 1) {
    throw new LedgerError("USER_NOT_FOUND", "User not found", 404);
  }
  return result.rows[0].status as string;
}

async function playerAccounts(client: DbClient, userId: string) {
  const result = await client.query<AccountRow>(
    `SELECT id, account_type, owner_user_id
     FROM ledger_accounts
     WHERE owner_user_id = $1 AND account_type IN ('AVAILABLE', 'LOCKED')`,
    [userId]
  );
  const available = result.rows.find((row) => row.account_type === "AVAILABLE");
  const locked = result.rows.find((row) => row.account_type === "LOCKED");
  if (!available || !locked) {
    throw new LedgerError("ACCOUNT_NOT_FOUND", "Player ledger accounts not found", 404);
  }
  return { available, locked };
}

async function systemAccount(client: DbClient, accountType: "HOUSE" | "ISSUANCE" | "FEE") {
  const result = await client.query<AccountRow>(
    `SELECT id, account_type, owner_user_id
     FROM ledger_accounts
     WHERE account_type = $1 AND owner_user_id IS NULL AND pool_code IS NULL`,
    [accountType]
  );
  if (result.rowCount !== 1) {
    throw new LedgerError("ACCOUNT_NOT_FOUND", `${accountType} account not found`, 500);
  }
  return result.rows[0];
}

function assertBalanced(postings: Posting[]) {
  if (postings.length < 2) {
    throw new LedgerError("UNBALANCED_JOURNAL", "Journal needs at least two lines");
  }
  let debit = 0n;
  let credit = 0n;
  for (const posting of postings) {
    if (posting.amount <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", "Posting amount must be positive");
    }
    if (posting.side === "debit") debit += posting.amount;
    else credit += posting.amount;
  }
  if (debit !== credit) {
    throw new LedgerError("UNBALANCED_JOURNAL", "Debit total must equal credit total");
  }
}

async function writeJournal(
  client: DbClient,
  input: {
    operation: LedgerOperation;
    businessRef: string;
    payloadHash: string;
    actor: string;
    idempotencyKey: string;
    userId: string;
    postings: Posting[];
    available: bigint;
    locked: bigint;
  }
): Promise<JournalResult> {
  assertBalanced(input.postings);
  if (input.available < 0n || input.locked < 0n) {
    throw new LedgerError("NEGATIVE_BALANCE", "Available and Locked cannot be negative");
  }

  const journal = await client.query(
    `INSERT INTO ledger_journals (operation, business_ref, payload_hash, actor)
     VALUES ($1, $2, $3, $4)
     RETURNING id, created_at::text AS created_at`,
    [input.operation, input.businessRef, input.payloadHash, input.actor]
  );
  const journalId = journal.rows[0].id as string;
  const createdAt = journal.rows[0].created_at as string;

  for (const posting of input.postings) {
    await client.query(
      `INSERT INTO ledger_entries (created_at, journal_id, account_id, side, amount)
       VALUES ($1::timestamptz, $2, $3, $4, $5)`,
      [createdAt, journalId, posting.accountId, posting.side, posting.amount.toString()]
    );
  }

  await client.query(
    `UPDATE wallets
     SET available_balance = $2,
         locked_balance = $3,
         version = version + 1,
         updated_at = now()
     WHERE user_id = $1`,
    [input.userId, input.available.toString(), input.locked.toString()]
  );

  try {
    await client.query(
      `INSERT INTO ledger_idempotency (idempotency_key, payload_hash, journal_id, journal_created_at)
       VALUES ($1, $2, $3, $4::timestamptz)`,
      [input.idempotencyKey, input.payloadHash, journalId, createdAt]
    );
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "23505") {
      throw new LedgerError("IDEMPOTENCY_RACE", "Idempotency key already committed", 409);
    }
    throw error;
  }

  return {
    journalId,
    journalCreatedAt: createdAt,
    operation: input.operation,
    businessRef: input.businessRef,
    replayed: false,
    wallet: await readWallet(client, input.userId)
  };
}

async function runCommand(
  pool: DbPool,
  command: CommandBase,
  payload: Record<string, string>,
  execute: (client: DbClient, payloadHash: string) => Promise<JournalResult>
): Promise<JournalResult> {
  const idempotencyKey = requireKey(command.idempotencyKey);
  const payloadHash = hashLedgerPayload(payload);

  try {
    const result = await withTransaction(pool, async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [idempotencyKey]);
      const replayed = await replayIfPresent(client, idempotencyKey, payloadHash, command.userId);
      if (replayed) return replayed;
      return execute(client, payloadHash);
    });
    await cacheWalletSnapshot(result.wallet);
    return result;
  } catch (error) {
    if (error instanceof LedgerError && error.code === "IDEMPOTENCY_RACE") {
      const replayed = await withTransaction(pool, async (client) => {
        const existing = await replayIfPresent(client, idempotencyKey, payloadHash, command.userId);
        if (!existing) {
          throw new LedgerError("IDEMPOTENCY_CONFLICT", "Idempotency replay failed", 409);
        }
        return existing;
      });
      await cacheWalletSnapshot(replayed.wallet);
      return replayed;
    }
    throw error;
  }
}

export async function ensureUserAccounts(pool: DbPool, userId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    await ensureUserAccountsTx(client, userId);
  });
}

export async function ensureUserAccountsTx(client: DbClient, userId: string): Promise<void> {
  await client.query(
    `INSERT INTO wallets (user_id, available_balance, locked_balance)
     VALUES ($1, 0, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
  for (const accountType of ["AVAILABLE", "LOCKED"] as const) {
    const existing = await client.query(
      `SELECT id FROM ledger_accounts WHERE owner_user_id = $1 AND account_type = $2`,
      [userId, accountType]
    );
    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO ledger_accounts (account_type, owner_user_id) VALUES ($1, $2)`,
        [accountType, userId]
      );
    }
  }
}

export async function getWallet(pool: DbPool, userId: string): Promise<WalletSnapshot> {
  const client = await pool.connect();
  try {
    await client.query("SET search_path TO casino, public");
    return await readWallet(client, userId);
  } finally {
    client.release();
  }
}

export async function grant(pool: DbPool, command: GrantCommand): Promise<JournalResult> {
  const amount = parseAmount(command.amount);
  return runCommand(
    pool,
    command,
    {
      operation: "GRANT",
      userId: command.userId,
      amount: amount.toString(),
      businessRef: command.businessRef
    },
    async (client, payloadHash) => {
      const accounts = await playerAccounts(client, command.userId);
      const issuance = await systemAccount(client, "ISSUANCE");
      await lockAccounts(client, [accounts.available.id, accounts.locked.id, issuance.id]);
      const wallet = await lockWallet(client, command.userId);
      const available = asBigInt(wallet.available_balance) + amount;
      const locked = asBigInt(wallet.locked_balance);
      return writeJournal(client, {
        operation: "GRANT",
        businessRef: command.businessRef,
        payloadHash,
        actor: command.actor,
        idempotencyKey: command.idempotencyKey,
        userId: command.userId,
        postings: [
          { accountId: issuance.id, side: "debit", amount },
          { accountId: accounts.available.id, side: "credit", amount }
        ],
        available,
        locked
      });
    }
  );
}

export async function grantTx(
  client: DbClient,
  command: GrantCommand
): Promise<JournalResult> {
  const amount = parseAmount(command.amount);
  const idempotencyKey = requireKey(command.idempotencyKey);
  const payloadHash = hashLedgerPayload({
    operation: "GRANT",
    userId: command.userId,
    amount: amount.toString(),
    businessRef: command.businessRef
  });
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [idempotencyKey]);
  const replayed = await replayIfPresent(client, idempotencyKey, payloadHash, command.userId);
  if (replayed) return replayed;

  const accounts = await playerAccounts(client, command.userId);
  const issuance = await systemAccount(client, "ISSUANCE");
  await lockAccounts(client, [accounts.available.id, accounts.locked.id, issuance.id]);
  const wallet = await lockWallet(client, command.userId);
  return writeJournal(client, {
    operation: "GRANT",
    businessRef: command.businessRef,
    payloadHash,
    actor: command.actor,
    idempotencyKey,
    userId: command.userId,
    postings: [
      { accountId: issuance.id, side: "debit", amount },
      { accountId: accounts.available.id, side: "credit", amount }
    ],
    available: asBigInt(wallet.available_balance) + amount,
    locked: asBigInt(wallet.locked_balance)
  });
}

export async function lockFunds(pool: DbPool, command: LockCommand): Promise<JournalResult> {
  const amount = parseAmount(command.amount);
  return runCommand(
    pool,
    command,
    {
      operation: "LOCK",
      userId: command.userId,
      amount: amount.toString(),
      businessRef: command.businessRef
    },
    async (client, payloadHash) => {
      const status = await userStatus(client, command.userId);
      if (status === "locked" || status === "banned") {
        throw new LedgerError("USER_LOCKED", "User cannot lock new coins", 403);
      }
      const accounts = await playerAccounts(client, command.userId);
      await lockAccounts(client, [accounts.available.id, accounts.locked.id]);
      const wallet = await lockWallet(client, command.userId);
      const available = asBigInt(wallet.available_balance);
      const locked = asBigInt(wallet.locked_balance);
      if (available < amount) {
        throw new LedgerError("INSUFFICIENT_AVAILABLE", "Available balance is too low");
      }
      return writeJournal(client, {
        operation: "LOCK",
        businessRef: command.businessRef,
        payloadHash,
        actor: command.actor,
        idempotencyKey: command.idempotencyKey,
        userId: command.userId,
        postings: [
          { accountId: accounts.available.id, side: "debit", amount },
          { accountId: accounts.locked.id, side: "credit", amount }
        ],
        available: available - amount,
        locked: locked + amount
      });
    }
  );
}

export async function refund(pool: DbPool, command: RefundCommand): Promise<JournalResult> {
  const amount = parseAmount(command.amount);
  return runCommand(
    pool,
    command,
    {
      operation: "REFUND",
      userId: command.userId,
      amount: amount.toString(),
      businessRef: command.businessRef
    },
    async (client, payloadHash) => {
      const accounts = await playerAccounts(client, command.userId);
      await lockAccounts(client, [accounts.available.id, accounts.locked.id]);
      const wallet = await lockWallet(client, command.userId);
      const available = asBigInt(wallet.available_balance);
      const locked = asBigInt(wallet.locked_balance);
      if (locked < amount) {
        throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
      }
      return writeJournal(client, {
        operation: "REFUND",
        businessRef: command.businessRef,
        payloadHash,
        actor: command.actor,
        idempotencyKey: command.idempotencyKey,
        userId: command.userId,
        postings: [
          { accountId: accounts.locked.id, side: "debit", amount },
          { accountId: accounts.available.id, side: "credit", amount }
        ],
        available: available + amount,
        locked: locked - amount
      });
    }
  );
}

export const unlockFunds = refund;

export async function settleLoss(pool: DbPool, command: SettleLossCommand): Promise<JournalResult> {
  const amount = parseAmount(command.amount);
  return runCommand(
    pool,
    command,
    {
      operation: "SETTLE_LOSS",
      userId: command.userId,
      amount: amount.toString(),
      businessRef: command.businessRef
    },
    async (client, payloadHash) => {
      const accounts = await playerAccounts(client, command.userId);
      const house = await systemAccount(client, "HOUSE");
      await lockAccounts(client, [accounts.available.id, accounts.locked.id, house.id]);
      const wallet = await lockWallet(client, command.userId);
      const available = asBigInt(wallet.available_balance);
      const locked = asBigInt(wallet.locked_balance);
      if (locked < amount) {
        throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
      }
      return writeJournal(client, {
        operation: "SETTLE_LOSS",
        businessRef: command.businessRef,
        payloadHash,
        actor: command.actor,
        idempotencyKey: command.idempotencyKey,
        userId: command.userId,
        postings: [
          { accountId: accounts.locked.id, side: "debit", amount },
          { accountId: house.id, side: "credit", amount }
        ],
        available,
        locked: locked - amount
      });
    }
  );
}

export async function settleWin(pool: DbPool, command: SettleWinCommand): Promise<JournalResult> {
  const stake = parseAmount(command.stake, "stake");
  const payout = parseAmount(command.payout, "payout");
  if (payout < stake) {
    throw new LedgerError("INVALID_AMOUNT", "SETTLE_WIN payout must be at least the stake");
  }
  return runCommand(
    pool,
    command,
    {
      operation: "SETTLE_WIN",
      userId: command.userId,
      stake: stake.toString(),
      payout: payout.toString(),
      businessRef: command.businessRef
    },
    async (client, payloadHash) => {
      const accounts = await playerAccounts(client, command.userId);
      const house = await systemAccount(client, "HOUSE");
      await lockAccounts(client, [accounts.available.id, accounts.locked.id, house.id]);
      const wallet = await lockWallet(client, command.userId);
      const available = asBigInt(wallet.available_balance);
      const locked = asBigInt(wallet.locked_balance);
      if (locked < stake) {
        throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
      }
      const profit = payout - stake;
      const postings: Posting[] = [
        { accountId: accounts.locked.id, side: "debit", amount: stake },
        { accountId: accounts.available.id, side: "credit", amount: payout }
      ];
      if (profit > 0n) {
        postings.splice(1, 0, { accountId: house.id, side: "debit", amount: profit });
      }
      return writeJournal(client, {
        operation: "SETTLE_WIN",
        businessRef: command.businessRef,
        payloadHash,
        actor: command.actor,
        idempotencyKey: command.idempotencyKey,
        userId: command.userId,
        postings,
        available: available + payout,
        locked: locked - stake
      });
    }
  );
}
