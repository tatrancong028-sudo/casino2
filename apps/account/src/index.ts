import { health } from "@casino/shared";

export const serviceName = "account";

export function getHealth() {
  return health(serviceName);
}

export { AuthError } from "./errors.js";
export {
  login,
  refresh,
  register,
  revoke,
  type AuthTokens,
  type LoginInput,
  type PublicUser,
  type RegisterInput
} from "./auth.js";
export { authenticateAccessToken } from "./access.js";
export { verifyAccessToken, type AccessClaims } from "./tokens.js";
