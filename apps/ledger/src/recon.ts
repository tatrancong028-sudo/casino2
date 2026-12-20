import { asBigInt, type DbClient, type DbPool } from "@casino/shared";
import {
  publishReconAlert,
  readWalletCache,
  RECON_ALERT_CHANNEL
} from "./cache.js";

export type ReconMismatchKind =
  | "UNBALANCED_LEDGER"
  | "WALLET_CACHE"
  | "REDIS_CACHE"
  | "CIRCULATING"
  | "NEGATIVE_LEDGER";

export type ReconMismatch = {
  kind: ReconMismatchKind;
  message: string;
  detail: Record<string, string>;
};

export type ReconReport = {
  ok: boolean;
  checkedAt: string;
  debitTotal: string;
  creditTotal: string;
  circulating: string;
  issuance: string;
  house: string;
  fee: string;
  jackpot: string;
  mismatches: ReconMismatch[];
};

type AccountBalanceRow = {
  id: string;
  account_type: string;
  owner_user_id: string | null;
  pool_code: string | null;
  balance: string;
};

async function withSearchPath<T>(pool: DbPool, fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("SET search_path TO casino, public");
    return await fn(client);
  } finally {
    client.release();
  }
}

function signedBalanceSql(): string {
  return `
    COALESCE(SUM(
      CASE
        WHEN a.account_type = 'ISSUANCE' AND e.side = 'debit' THEN e.amount
        WHEN a.account_type = 'ISSUANCE' AND e.side = 'credit' THEN -e.amount
        WHEN a.account_type <> 'ISSUANCE' AND e.side = 'credit' THEN e.amount
        WHEN a.account_type <> 'ISSUANCE' AND e.side = 'debit' THEN -e.amount
        ELSE 0
      END
    ), 0)::text
  `;
}

export async function reconcileLedger(pool: DbPool): Promise<ReconReport> {
  return withSearchPath(pool, async (client) => {
    const totals = await client.query(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE side = 'debit'), 0)::text AS debit,
         COALESCE(SUM(amount) FILTER (WHERE side = 'credit'), 0)::text AS credit
       FROM ledger_entries`
    );
    const debitTotal = totals.rows[0].debit as string;
    const creditTotal = totals.rows[0].credit as string;
    const mismatches: ReconMismatch[] = [];

    if (debitTotal !== creditTotal) {
      mismatches.push({
        kind: "UNBALANCED_LEDGER",
        message: "Tong No does not equal Tong Co",
        detail: { debitTotal, creditTotal }
      });
    }

    const accounts = await client.query<AccountBalanceRow>(
      `SELECT a.id, a.account_type, a.owner_user_id, a.pool_code,
              ${signedBalanceSql()} AS balance
       FROM ledger_accounts a
       LEFT JOIN ledger_entries e ON e.account_id = a.id
       GROUP BY a.id`
    );

    const wallets = await client.query(
      `SELECT user_id, available_balance::text, locked_balance::text, version::text
       FROM wallets`
    );
    const walletByUser = new Map(
      wallets.rows.map((row) => [
        row.user_id as string,
        {
          available: row.available_balance as string,
          locked: row.locked_balance as string,
          version: row.version as string
        }
      ])
    );

    let availableLedger = 0n;
    let lockedLedger = 0n;
    let jackpot = 0n;
    let issuance = 0n;
    let house = 0n;
    let fee = 0n;

    for (const account of accounts.rows) {
      const balance = asBigInt(account.balance);
      if (account.account_type === "AVAILABLE" || account.account_type === "LOCKED") {
        if (balance < 0n) {
          mismatches.push({
            kind: "NEGATIVE_LEDGER",
            message: `${account.account_type} ledger balance is negative`,
            detail: {
              accountId: account.id,
              userId: account.owner_user_id ?? "",
              balance: account.balance
            }
          });
        }
      }
      if (account.account_type === "AVAILABLE") {
        availableLedger += balance;
        const wallet = account.owner_user_id ? walletByUser.get(account.owner_user_id) : undefined;
        if (!wallet) {
          mismatches.push({
            kind: "WALLET_CACHE",
            message: "AVAILABLE account has no wallet snapshot",
            detail: { userId: account.owner_user_id ?? "", ledgerAvailable: account.balance }
          });
        } else if (wallet.available !== account.balance) {
          mismatches.push({
            kind: "WALLET_CACHE",
            message: "Wallet available cache differs from AVAILABLE ledger",
            detail: {
              userId: account.owner_user_id ?? "",
              walletAvailable: wallet.available,
              ledgerAvailable: account.balance
            }
          });
        }
      }
      if (account.account_type === "LOCKED") {
        lockedLedger += balance;
        const wallet = account.owner_user_id ? walletByUser.get(account.owner_user_id) : undefined;
        if (!wallet) {
          mismatches.push({
            kind: "WALLET_CACHE",
            message: "LOCKED account has no wallet snapshot",
            detail: { userId: account.owner_user_id ?? "", ledgerLocked: account.balance }
          });
        } else if (wallet.locked !== account.balance) {
          mismatches.push({
            kind: "WALLET_CACHE",
            message: "Wallet locked cache differs from LOCKED ledger",
            detail: {
              userId: account.owner_user_id ?? "",
              walletLocked: wallet.locked,
              ledgerLocked: account.balance
            }
          });
        }
      }
      if (account.account_type === "JACKPOT") jackpot += balance;
      if (account.account_type === "ISSUANCE") issuance += balance;
      if (account.account_type === "HOUSE") house += balance;
      if (account.account_type === "FEE") fee += balance;
    }

    let availableCache = 0n;
    let lockedCache = 0n;
    for (const wallet of walletByUser.values()) {
      availableCache += asBigInt(wallet.available);
      lockedCache += asBigInt(wallet.locked);
    }

    const circulatingLedger = availableLedger + lockedLedger + jackpot;
    const circulatingCache = availableCache + lockedCache + jackpot;
    if (circulatingLedger !== circulatingCache) {
      mismatches.push({
        kind: "CIRCULATING",
        message: "Circulating xu from wallets differs from ledger",
        detail: {
          circulatingLedger: circulatingLedger.toString(),
          circulatingCache: circulatingCache.toString()
        }
      });
    }

    const booksIdentity = availableLedger + lockedLedger + jackpot + house + fee;
    if (issuance !== booksIdentity) {
      mismatches.push({
        kind: "CIRCULATING",
        message: "ISSUANCE does not equal Available + Locked + Jackpot + House + Fee",
        detail: {
          issuance: issuance.toString(),
          booksIdentity: booksIdentity.toString()
        }
      });
    }

    if (process.env.REDIS_URL) {
      for (const [userId, wallet] of walletByUser) {
        const cached = await readWalletCache(userId);
        if (!cached) continue;
        if (cached.available !== wallet.available || cached.locked !== wallet.locked) {
          mismatches.push({
            kind: "REDIS_CACHE",
            message: "Redis wallet cache differs from ledger snapshot",
            detail: {
              userId,
              redisAvailable: cached.available,
              redisLocked: cached.locked,
              walletAvailable: wallet.available,
              walletLocked: wallet.locked
            }
          });
        }
      }
    }

    return {
      ok: mismatches.length === 0,
      checkedAt: new Date().toISOString(),
      debitTotal,
      creditTotal,
      circulating: circulatingLedger.toString(),
      issuance: issuance.toString(),
      house: house.toString(),
      fee: fee.toString(),
      jackpot: jackpot.toString(),
      mismatches
    };
  });
}

export async function runReconciliation(pool: DbPool): Promise<ReconReport> {
  const report = await reconcileLedger(pool);
  if (!report.ok) {
    console.error(
      JSON.stringify({
        level: "error",
        alert: "ledger.recon.mismatch",
        channel: RECON_ALERT_CHANNEL,
        report
      })
    );
    await publishReconAlert({
      type: "ledger.recon.mismatch",
      report
    });
  }
  return report;
}
