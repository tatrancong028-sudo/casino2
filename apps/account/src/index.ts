import { health } from "@casino/shared";

export const serviceName = "account";

export function getHealth() {
  return health(serviceName);
}

export { AuthError } from "./errors.js";
export {
  assertActiveSession,
  confirmTwoFactorChange,
  getDevicesForSession,
  isTwoFactorChallenge,
  login,
  oauthLogin,
  refresh,
  register,
  revoke,
  sendOtp,
  startTwoFactorChange,
  trustDeviceForSession,
  verifyLoginOtp,
  type AuthTokens,
  type LoginInput,
  type LoginOutcome,
  type PublicUser,
  type RegisterInput,
  type TwoFactorChallenge
} from "./auth.js";
export {
  listOAuthProviders,
  mintStubOAuthToken,
  resetOAuthFetch,
  setOAuthFetch
} from "./oauth.js";
export { peekDevOtp } from "./otp.js";
export { closeAccountRedis } from "./redis.js";
export { verifyAccessToken } from "./tokens.js";
export type { DeviceRow } from "./devices.js";
