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
