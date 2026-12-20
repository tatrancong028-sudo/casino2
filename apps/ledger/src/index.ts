import { ACCOUNT_TYPES, health, type AccountType } from "@casino/shared";

export const serviceName = "ledger";

export function getHealth() {
  return health(serviceName);
}

export function isAccountType(value: string): value is AccountType {
  return (ACCOUNT_TYPES as readonly string[]).includes(value);
}

export { LedgerError } from "./errors.js";
export {
  BATCH_SETTLE_GAMES,
  settleBatch,
  type BatchSettleCommand,
  type BatchSettleGame,
  type BatchSettleItem,
  type BatchSettleOutcome,
  type BatchSettleResult
} from "./batch.js";
export {
  cacheWalletSnapshot,
  closeRedis,
  readWalletCache,
  RECON_ALERT_CHANNEL,
  walletCacheKey
} from "./cache.js";
export {
  ensureUserAccounts,
  ensureUserAccountsTx,
  getWallet,
  grant,
  grantTx,
  lockFunds,
  refund,
  settleLoss,
  settleWin,
  unlockFunds,
  type GrantCommand,
  type JournalResult,
  type LockCommand,
  type RefundCommand,
  type SettleLossCommand,
  type SettleWinCommand,
  type WalletSnapshot
} from "./engine.js";
export { reconcileLedger, runReconciliation, type ReconMismatch, type ReconReport } from "./recon.js";
export { reconIntervalMs, startReconJob, type ReconJobHandle } from "./recon-job.js";
