import {
  clearPendingOtp,
  clearSession,
  getOrCreateFingerprint,
  readSession,
  toStoredSession,
  writeSession
} from "./session.js";
import type {
  ApiErrorBody,
  AuthSession,
  KeyValueStore,
  LoginOutcome,
  OAuthProviderInfo
} from "./types.js";
import { isAuthSession, isTwoFactorChallenge } from "./types.js";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message || body.error || "Request failed");
    this.name = "ApiError";
    this.status = status;
    this.code = body.error || "REQUEST_FAILED";
    this.body = body;
  }
}

export type AuthClientOptions = {
  baseUrl?: string;
  store: KeyValueStore;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

const NO_REFRESH_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/oauth",
  "/auth/refresh",
  "/auth/otp/verify",
  "/auth/otp/send"
]);

export function createAuthClient(options: AuthClientOptions) {
  const baseUrl = options.baseUrl ?? "";
  const store = options.store;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? Date.now;
  let refreshInFlight: Promise<AuthSession | null> | null = null;

  function urlFor(path: string): string {
    return `${baseUrl}${path}`;
  }

  async function parseBody(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return { error: "INVALID_JSON", message: text };
    }
  }

  async function rawFetch(path: string, init: RequestInit, accessToken?: string | null): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!headers.has("content-type") && init.body) {
      headers.set("content-type", "application/json");
    }
    headers.set("x-device-fingerprint", getOrCreateFingerprint(store));
    if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);
    return fetchImpl(urlFor(path), { ...init, headers });
  }

  async function refreshSession(): Promise<AuthSession | null> {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      const current = readSession(store);
      if (!current?.refreshToken) {
        clearSession(store);
        return null;
      }
      const response = await rawFetch("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refreshToken: current.refreshToken })
      });
      const body = await parseBody(response);
      if (!response.ok || !isAuthSession(body)) {
        clearSession(store);
        return null;
      }
      const next = toStoredSession(body, now());
      writeSession(store, next);
      return next;
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
    const session = readSession(store);
    let accessToken = session?.accessToken ?? null;
    if (
      session &&
      session.expiresAt <= now() + 5_000 &&
      session.refreshToken &&
      !NO_REFRESH_PATHS.has(path)
    ) {
      const refreshed = await refreshSession();
      accessToken = refreshed?.accessToken ?? null;
    }

    const response = await rawFetch(path, init, accessToken);
    if (
      response.status === 401 &&
      !retried &&
      !NO_REFRESH_PATHS.has(path) &&
      readSession(store)?.refreshToken
    ) {
      const refreshed = await refreshSession();
      if (refreshed) {
        return request<T>(path, init, true);
      }
    }

    const body = await parseBody(response);
    if (!response.ok) {
      throw new ApiError(response.status, (body ?? {}) as ApiErrorBody);
    }
    return body as T;
  }

  function storeOutcome(outcome: LoginOutcome): LoginOutcome {
    if (isTwoFactorChallenge(outcome)) {
      return outcome;
    }
    if (isAuthSession(outcome)) {
      writeSession(store, toStoredSession(outcome, now()));
      clearPendingOtp(store);
    }
    return outcome;
  }

  return {
    request,
    refreshSession,
    getSession() {
      return readSession(store);
    },
    async register(input: {
      username?: string;
      email?: string;
      phone?: string;
      password: string;
    }): Promise<AuthSession> {
      const outcome = await request<AuthSession>("/auth/register", {
        method: "POST",
        body: JSON.stringify(input)
      });
      storeOutcome(outcome);
      return readSession(store) as AuthSession;
    },
    async login(identifier: string, password: string): Promise<LoginOutcome> {
      const outcome = await request<LoginOutcome>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password })
      });
      return storeOutcome(outcome);
    },
    async oauth(provider: string, token: string): Promise<LoginOutcome> {
      const outcome = await request<LoginOutcome>("/auth/oauth", {
        method: "POST",
        body: JSON.stringify({ provider, token })
      });
      return storeOutcome(outcome);
    },
    async listProviders(): Promise<OAuthProviderInfo[]> {
      const body = await request<{ providers: OAuthProviderInfo[] }>("/auth/oauth/providers");
      return body.providers ?? [];
    },
    async sendOtp(challengeId: string): Promise<{ challengeId: string; destination: string }> {
      return request("/auth/otp/send", {
        method: "POST",
        body: JSON.stringify({ challengeId })
      });
    },
    async verifyOtp(challengeId: string, code: string): Promise<AuthSession> {
      const outcome = await request<AuthSession>("/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId, code })
      });
      storeOutcome(outcome);
      return readSession(store) as AuthSession;
    },
    async devices() {
      return request<{ devices: unknown[] }>("/auth/devices");
    },
    async logout(): Promise<void> {
      const session = readSession(store);
      try {
        await request("/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refreshToken: session?.refreshToken })
        });
      } catch {
        // Session is cleared locally even if revoke fails.
      }
      clearSession(store);
      clearPendingOtp(store);
    }
  };
}

export type AuthClient = ReturnType<typeof createAuthClient>;
