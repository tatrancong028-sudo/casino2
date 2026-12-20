export type PublicUser = {
  id: string;
  username: string;
  email: string | null;
  phone: string | null;
  displayName: string;
};

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  expiresAt: number;
  user: PublicUser;
  wallet: { available: string; locked: string };
  device?: { id: string; trusted: boolean };
};

export type TwoFactorChallenge = {
  requiresTwoFactor: true;
  challengeId: string;
  destination: string;
};

export type LoginOutcome = AuthSession | TwoFactorChallenge;

export type ApiErrorBody = {
  error?: string;
  message?: string;
  scope?: string;
};

export type OAuthProviderInfo = {
  name: string;
  configured: boolean;
  clientId?: string;
};

export type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function isTwoFactorChallenge(value: unknown): value is TwoFactorChallenge {
  return Boolean(
    value &&
      typeof value === "object" &&
      "requiresTwoFactor" in value &&
      (value as TwoFactorChallenge).requiresTwoFactor === true
  );
}

export function isAuthSession(value: unknown): value is Omit<AuthSession, "expiresAt"> {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as AuthSession).accessToken === "string" &&
      typeof (value as AuthSession).refreshToken === "string"
  );
}
