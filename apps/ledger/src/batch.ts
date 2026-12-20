import { randomUUID } from "node:crypto";
import {
  asBigInt,
  withTransaction,
  type DbClient,
  type DbPool
} from "@casino/shared";
import { cacheWalletSnapshot } from "./cache.js";
import {
  hashLedgerPayload,
  parseAmount,
  replayIfPresent,
  requireKey,
  type JournalResult,
  type LedgerOperation,
  type WalletSnapshot
} from "./engine.js";
import { LedgerError } from "./errors.js";

const DEFAULT_CHUNK_SIZE = 100;
const MAX_BATCH_ITEMS = 2000;
const MAX_CHUNK_SIZE = 500;

export const BATCH_SETTLE_GAMES = ["tai-xiu", "xoc-dia", "lo-de", "baccarat", "bau-cua"] as const;
export type BatchSettleGame = (typeof BATCH_SETTLE_GAMES)[number];

export type BatchSettleOutcome = "win" | "loss" | "refund";

export type BatchSettleItem = {
  idempotencyKey: string;
  userId: string;
  businessRef: string;
  outcome: BatchSettleOutcome;
  amount?: unknown;
  stake?: unknown;
  payout?: unknown;
};

export type BatchSettleCommand = {
  actor: string;
  gameCode?: string;
  items: BatchSettleItem[];
  chunkSize?: number;
};

export type BatchSettleResult = {
  gameCode: string | null;
  settled: number;
  replayed: number;
  chunks: number;
  results: JournalResult[];
};

type PreparedItem = {
  index: number;
  idempotencyKey: string;
  userId: string;
  businessRef: string;
  operation: LedgerOperation;
  payloadHash: string;
  stake: bigint;
  payout: bigint;
};

type AccountRow = {
  id: string;
  account_type: string;
  owner_user_id: string | null;
};

type PlayerAccounts = {
  availableId: string;
  lockedId: string;
};

type WalletState = {
  userId: string;
  available: bigint;
  locked: bigint;
  version: string;
};

type PendingJournal = {
  item: PreparedItem;
  journalId: string;
  postings: { accountId: string; side: "debit" | "credit"; amount: bigint }[];
};

function isBatchGame(value: string): value is BatchSettleGame {
  return (BATCH_SETTLE_GAMES as readonly string[]).includes(value);
}

function prepareItem(item: BatchSettleItem, index: number): PreparedItem {
  const idempotencyKey = requireKey(item.idempotencyKey);
  if (!item.userId) {
    throw new LedgerError("USER_REQUIRED", "userId is required");
  }
  if (!item.businessRef) {
    throw new LedgerError("BUSINESS_REF_REQUIRED", "businessRef is required");
  }

  if (item.outcome === "win") {
    const stake = parseAmount(item.stake, "stake");
    const payout = parseAmount(item.payout, "payout");
    if (payout < stake) {
      throw new LedgerError("INVALID_AMOUNT", "SETTLE_WIN payout must be at least the stake");
    }
    return {
      index,
      idempotencyKey,
      userId: item.userId,
      businessRef: item.businessRef,
      operation: "SETTLE_WIN",
      payloadHash: hashLedgerPayload({
        operation: "SETTLE_WIN",
        userId: item.userId,
        stake: stake.toString(),
        payout: payout.toString(),
        businessRef: item.businessRef
      }),
      stake,
      payout
    };
  }

  if (item.outcome === "loss" || item.outcome === "refund") {
    const amount = parseAmount(item.amount ?? item.stake);
    const operation = item.outcome === "loss" ? "SETTLE_LOSS" : "REFUND";
    return {
      index,
      idempotencyKey,
      userId: item.userId,
      businessRef: item.businessRef,
      operation,
      payloadHash: hashLedgerPayload({
        operation,
        userId: item.userId,
        amount: amount.toString(),
        businessRef: item.businessRef
      }),
      stake: amount,
      payout: 0n
    };
  }

  throw new LedgerError("INVALID_OUTCOME", "outcome must be win, loss, or refund");
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function loadReplayMap(
  client: DbClient,
  items: PreparedItem[]
): Promise<Map<string, JournalResult>> {
  const keys = items.map((item) => item.idempotencyKey);
  const existing = await client.query(
    `SELECT i.idempotency_key, i.payload_hash, i.journal_id, i.journal_created_at,
            j.operation, j.business_ref
     FROM ledger_idempotency i
     JOIN ledger_journals j
       ON j.id = i.journal_id AND j.created_at = i.journal_created_at
     WHERE i.idempotency_key = ANY($1::varchar[])`,
    [keys]
  );

  const byKey = new Map(items.map((item) => [item.idempotencyKey, item]));
  const replays = new Map<string, JournalResult>();
  const userIds = [...new Set(items.map((item) => item.userId))];
  const wallets = await client.query(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
     FROM wallets WHERE user_id = ANY($1::uuid[])`,
    [userIds]
  );
  const walletByUser = new Map<string, WalletSnapshot>(
    wallets.rows.map((row) => [
      row.user_id as string,
      {
        userId: row.user_id as string,
        available: row.available_balance as string,
        locked: row.locked_balance as string,
        version: row.version as string
      }
    ])
  );

  for (const row of existing.rows) {
    const item = byKey.get(row.idempotency_key as string);
    if (!item) continue;
    if (row.payload_hash !== item.payloadHash) {
      throw new LedgerError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was reused with a different payload",
        409
      );
    }
    const wallet = walletByUser.get(item.userId);
    if (!wallet) {
      throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
    }
    replays.set(item.idempotencyKey, {
      journalId: row.journal_id as string,
      journalCreatedAt: String(row.journal_created_at),
      operation: row.operation as LedgerOperation,
      businessRef: row.business_ref as string,
      replayed: true,
      wallet
    });
  }
  return replays;
}

async function houseAccount(client: DbClient): Promise<AccountRow> {
  const result = await client.query<AccountRow>(
    `SELECT id, account_type, owner_user_id
     FROM ledger_accounts
     WHERE account_type = 'HOUSE' AND owner_user_id IS NULL AND pool_code IS NULL`
  );
  if (result.rowCount !== 1) {
    throw new LedgerError("ACCOUNT_NOT_FOUND", "HOUSE account not found", 500);
  }
  return result.rows[0];
}

async function loadPlayerAccounts(
  client: DbClient,
  userIds: string[]
): Promise<Map<string, PlayerAccounts>> {
  const result = await client.query<AccountRow>(
    `SELECT id, account_type, owner_user_id
     FROM ledger_accounts
     WHERE owner_user_id = ANY($1::uuid[])
       AND account_type IN ('AVAILABLE', 'LOCKED')`,
    [userIds]
  );
  const map = new Map<string, PlayerAccounts>();
  for (const userId of userIds) {
    const available = result.rows.find(
      (row) => row.owner_user_id === userId && row.account_type === "AVAILABLE"
    );
    const locked = result.rows.find(
      (row) => row.owner_user_id === userId && row.account_type === "LOCKED"
    );
    if (!available || !locked) {
      throw new LedgerError("ACCOUNT_NOT_FOUND", "Player ledger accounts not found", 404);
    }
    map.set(userId, { availableId: available.id, lockedId: locked.id });
  }
  return map;
}

async function lockAccounts(client: DbClient, accountIds: string[]): Promise<void> {
  const unique = [...new Set(accountIds)].sort();
  if (unique.length === 0) return;
  const result = await client.query(
    `SELECT id FROM ledger_accounts
     WHERE id = ANY($1::uuid[])
     ORDER BY id
     FOR UPDATE`,
    [unique]
  );
  if (result.rowCount !== unique.length) {
    throw new LedgerError("ACCOUNT_NOT_FOUND", "Ledger account not found", 404);
  }
}

async function lockWallets(client: DbClient, userIds: string[]): Promise<Map<string, WalletState>> {
  const unique = [...new Set(userIds)].sort();
  const result = await client.query(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
     FROM wallets
     WHERE user_id = ANY($1::uuid[])
     ORDER BY user_id
     FOR UPDATE`,
    [unique]
  );
  if (result.rowCount !== unique.length) {
    throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
  }
  return new Map(
    result.rows.map((row) => [
      row.user_id as string,
      {
        userId: row.user_id as string,
        available: asBigInt(row.available_balance as string),
        locked: asBigInt(row.locked_balance as string),
        version: row.version as string
      }
    ])
  );
}

function applyItem(
  item: PreparedItem,
  accounts: PlayerAccounts,
  houseId: string,
  wallet: WalletState
): PendingJournal["postings"] {
  if (item.operation === "REFUND") {
    if (wallet.locked < item.stake) {
      throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
    }
    wallet.available += item.stake;
    wallet.locked -= item.stake;
    return [
      { accountId: accounts.lockedId, side: "debit", amount: item.stake },
      { accountId: accounts.availableId, side: "credit", amount: item.stake }
    ];
  }

  if (item.operation === "SETTLE_LOSS") {
    if (wallet.locked < item.stake) {
      throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
    }
    wallet.locked -= item.stake;
    return [
      { accountId: accounts.lockedId, side: "debit", amount: item.stake },
      { accountId: houseId, side: "credit", amount: item.stake }
    ];
  }

  if (wallet.locked < item.stake) {
    throw new LedgerError("INSUFFICIENT_LOCKED", "Locked balance is too low");
  }
  const profit = item.payout - item.stake;
  wallet.available += item.payout;
  wallet.locked -= item.stake;
  const postings: PendingJournal["postings"] = [
    { accountId: accounts.lockedId, side: "debit", amount: item.stake }
  ];
  if (profit > 0n) {
    postings.push({ accountId: houseId, side: "debit", amount: profit });
  }
  postings.push({ accountId: accounts.availableId, side: "credit", amount: item.payout });
  return postings;
}

async function bulkWrite(
  client: DbClient,
  actor: string,
  createdAt: string,
  journals: PendingJournal[],
  wallets: Map<string, WalletState>,
  touchedUsers: Set<string>
): Promise<void> {
  if (journals.length === 0) return;

  await client.query(
    `INSERT INTO ledger_journals (id, created_at, operation, business_ref, payload_hash, actor)
     SELECT *
     FROM UNNEST(
       $1::uuid[],
       $2::timestamptz[],
       $3::text[]::ledger_operation[],
       $4::varchar[],
       $5::varchar[],
       $6::varchar[]
     )`,
    [
      journals.map((journal) => journal.journalId),
      journals.map(() => createdAt),
      journals.map((journal) => journal.item.operation),
      journals.map((journal) => journal.item.businessRef),
      journals.map((journal) => journal.item.payloadHash),
      journals.map(() => actor)
    ]
  );

  const entryCreated: string[] = [];
  const entryJournals: string[] = [];
  const entryAccounts: string[] = [];
  const entrySides: string[] = [];
  const entryAmounts: string[] = [];
  for (const journal of journals) {
    if (journal.postings.length < 2) {
      throw new LedgerError("UNBALANCED_JOURNAL", "Journal needs at least two lines");
    }
    let debit = 0n;
    let credit = 0n;
    for (const posting of journal.postings) {
      if (posting.amount <= 0n) {
        throw new LedgerError("INVALID_AMOUNT", "Posting amount must be positive");
      }
      if (posting.side === "debit") debit += posting.amount;
      else credit += posting.amount;
      entryCreated.push(createdAt);
      entryJournals.push(journal.journalId);
      entryAccounts.push(posting.accountId);
      entrySides.push(posting.side);
      entryAmounts.push(posting.amount.toString());
    }
    if (debit !== credit) {
      throw new LedgerError("UNBALANCED_JOURNAL", "Debit total must equal credit total");
    }
  }

  await client.query(
    `INSERT INTO ledger_entries (created_at, journal_id, account_id, side, amount)
     SELECT *
     FROM UNNEST(
       $1::timestamptz[],
       $2::uuid[],
       $3::uuid[],
       $4::text[]::ledger_side[],
       $5::bigint[]
     )`,
    [entryCreated, entryJournals, entryAccounts, entrySides, entryAmounts]
  );

  const userIds = [...touchedUsers];
  await client.query(
    `UPDATE wallets AS w
     SET available_balance = v.available_balance,
         locked_balance = v.locked_balance,
         version = w.version + 1,
         updated_at = now()
     FROM UNNEST($1::uuid[], $2::bigint[], $3::bigint[])
       AS v(user_id, available_balance, locked_balance)
     WHERE w.user_id = v.user_id`,
    [
      userIds,
      userIds.map((userId) => wallets.get(userId)!.available.toString()),
      userIds.map((userId) => wallets.get(userId)!.locked.toString())
    ]
  );

  try {
    await client.query(
      `INSERT INTO ledger_idempotency (idempotency_key, payload_hash, journal_id, journal_created_at)
       SELECT *
       FROM UNNEST($1::varchar[], $2::varchar[], $3::uuid[], $4::timestamptz[])`,
      [
        journals.map((journal) => journal.item.idempotencyKey),
        journals.map((journal) => journal.item.payloadHash),
        journals.map((journal) => journal.journalId),
        journals.map(() => createdAt)
      ]
    );
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "23505") {
      throw new LedgerError("IDEMPOTENCY_RACE", "Idempotency key already committed", 409);
    }
    throw error;
  }
}

async function readWallets(client: DbClient, userIds: string[]): Promise<Map<string, WalletSnapshot>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const result = await client.query(
    `SELECT user_id, available_balance::text, locked_balance::text, version::text
     FROM wallets WHERE user_id = ANY($1::uuid[])`,
    [unique]
  );
  return new Map(
    result.rows.map((row) => [
      row.user_id as string,
      {
        userId: row.user_id as string,
        available: row.available_balance as string,
        locked: row.locked_balance as string,
        version: row.version as string
      }
    ])
  );
}

async function settleChunk(
  pool: DbPool,
  actor: string,
  items: PreparedItem[]
): Promise<JournalResult[]> {
  const keys = [...new Set(items.map((item) => item.idempotencyKey))].sort();

  const run = () =>
    withTransaction(pool, async (client) => {
      for (const key of keys) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [key]);
      }

      const replays = await loadReplayMap(client, items);
      const pending = items.filter((item) => !replays.has(item.idempotencyKey));
      const results: JournalResult[] = new Array(items.length);
      const localIndex = new Map(items.map((item, offset) => [item.idempotencyKey, offset]));

      for (const item of items) {
        const replayed = replays.get(item.idempotencyKey);
        if (replayed) results[localIndex.get(item.idempotencyKey)!] = replayed;
      }

      if (pending.length === 0) {
        return items.map((item) => results[localIndex.get(item.idempotencyKey)!]);
      }

      const pendingUsers = [...new Set(pending.map((item) => item.userId))];
      const accounts = await loadPlayerAccounts(client, pendingUsers);
      const needsHouse = pending.some((item) => item.operation !== "REFUND");
      const house = needsHouse ? await houseAccount(client) : null;
      const accountIds = pendingUsers.flatMap((userId) => {
        const row = accounts.get(userId)!;
        return [row.availableId, row.lockedId];
      });
      if (house) accountIds.push(house.id);
      await lockAccounts(client, accountIds);
      const wallets = await lockWallets(client, pendingUsers);

      const createdAtRow = await client.query(`SELECT now()::text AS created_at`);
      const createdAt = createdAtRow.rows[0].created_at as string;
      const journals: PendingJournal[] = [];
      const touchedUsers = new Set<string>();

      for (const item of pending) {
        const wallet = wallets.get(item.userId);
        const player = accounts.get(item.userId);
        if (!wallet || !player) {
          throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
        }
        const postings = applyItem(item, player, house?.id ?? "", wallet);
        if (wallet.available < 0n || wallet.locked < 0n) {
          throw new LedgerError("NEGATIVE_BALANCE", "Available and Locked cannot be negative");
        }
        journals.push({ item, journalId: randomUUID(), postings });
        touchedUsers.add(item.userId);
      }

      await bulkWrite(client, actor, createdAt, journals, wallets, touchedUsers);
      const snapshots = await readWallets(client, pendingUsers);

      for (const journal of journals) {
        const wallet = snapshots.get(journal.item.userId);
        if (!wallet) {
          throw new LedgerError("WALLET_NOT_FOUND", "Wallet not found", 404);
        }
        results[localIndex.get(journal.item.idempotencyKey)!] = {
          journalId: journal.journalId,
          journalCreatedAt: createdAt,
          operation: journal.item.operation,
          businessRef: journal.item.businessRef,
          replayed: false,
          wallet
        };
      }

      return items.map((item) => {
        const result = results[localIndex.get(item.idempotencyKey)!];
        if (!result) {
          throw new LedgerError("BATCH_INCOMPLETE", "Batch settlement missed an item", 500);
        }
        return result;
      });
    });

  try {
    return await run();
  } catch (error) {
    if (error instanceof LedgerError && error.code === "IDEMPOTENCY_RACE") {
      return withTransaction(pool, async (client) => {
        const resolved: JournalResult[] = [];
        for (const item of items) {
          const replayed = await replayIfPresent(
            client,
            item.idempotencyKey,
            item.payloadHash,
            item.userId
          );
          if (!replayed) {
            throw new LedgerError("IDEMPOTENCY_CONFLICT", "Idempotency replay failed", 409);
          }
          resolved.push(replayed);
        }
        return resolved;
      });
    }
    throw error;
  }
}

export async function settleBatch(
  pool: DbPool,
  command: BatchSettleCommand
): Promise<BatchSettleResult> {
  if (!command.actor || command.actor.trim() === "") {
    throw new LedgerError("ACTOR_REQUIRED", "actor is required");
  }
  if (!Array.isArray(command.items) || command.items.length === 0) {
    throw new LedgerError("BATCH_EMPTY", "Batch settlement needs at least one item");
  }
  if (command.items.length > MAX_BATCH_ITEMS) {
    throw new LedgerError("BATCH_TOO_LARGE", `Batch settlement allows at most ${MAX_BATCH_ITEMS} items`);
  }
  if (command.gameCode && !isBatchGame(command.gameCode)) {
    throw new LedgerError(
      "INVALID_GAME",
      "Batch settlement supports tai-xiu, xoc-dia, lo-de, baccarat, and bau-cua"
    );
  }

  const chunkSize = command.chunkSize ?? DEFAULT_CHUNK_SIZE;
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > MAX_CHUNK_SIZE) {
    throw new LedgerError("INVALID_CHUNK_SIZE", `chunkSize must be an integer from 1 to ${MAX_CHUNK_SIZE}`);
  }

  const prepared = command.items.map((item, index) => prepareItem(item, index));
  const seen = new Set<string>();
  for (const item of prepared) {
    if (seen.has(item.idempotencyKey)) {
      throw new LedgerError("DUPLICATE_IDEMPOTENCY_KEY", "Batch contains a duplicate idempotency key");
    }
    seen.add(item.idempotencyKey);
  }

  const results: JournalResult[] = new Array(prepared.length);
  const chunks = chunkItems(prepared, chunkSize);
  for (const chunk of chunks) {
    const chunkResults = await settleChunk(pool, command.actor, chunk);
    chunk.forEach((item, offset) => {
      results[item.index] = chunkResults[offset];
    });
  }

  const uniqueWallets = new Map<string, WalletSnapshot>();
  for (const result of results) uniqueWallets.set(result.wallet.userId, result.wallet);
  for (const wallet of uniqueWallets.values()) {
    await cacheWalletSnapshot(wallet);
  }

  return {
    gameCode: command.gameCode ?? null,
    settled: results.filter((result) => !result.replayed).length,
    replayed: results.filter((result) => result.replayed).length,
    chunks: chunks.length,
    results
  };
}
