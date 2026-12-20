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
  adminAdjust,
  type AdjustDirection,
  type AdminAdjustCommand,
  type AdminAdjustResult,
  type WalletSnapshot
} from "./admin-adjust.js";
