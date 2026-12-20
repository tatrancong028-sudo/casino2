export const SESSION_KEY = "casino.lobby.session";

export type LobbySession = {
  accessToken: string;
  refreshToken?: string;
  username: string;
  availableXu?: string;
};

export type SessionStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function readSession(store: SessionStore): LobbySession | null {
  const raw = store.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LobbySession>;
    if (!parsed.accessToken || !parsed.username) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      username: parsed.username,
      availableXu: parsed.availableXu
    };
  } catch {
    return null;
  }
}

export function writeSession(store: SessionStore, session: LobbySession): void {
  store.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(store: SessionStore): void {
  store.removeItem(SESSION_KEY);
}

export function sessionFromAuthResponse(body: unknown): LobbySession | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as {
    accessToken?: unknown;
    refreshToken?: unknown;
    user?: { username?: unknown; displayName?: unknown };
    wallet?: { available?: unknown };
  };
  if (typeof record.accessToken !== "string" || record.accessToken.length === 0) return null;
  const username =
    (typeof record.user?.username === "string" && record.user.username) ||
    (typeof record.user?.displayName === "string" && record.user.displayName) ||
    "người chơi";
  return {
    accessToken: record.accessToken,
    refreshToken: typeof record.refreshToken === "string" ? record.refreshToken : undefined,
    username,
    availableXu: typeof record.wallet?.available === "string" ? record.wallet.available : undefined
  };
}
