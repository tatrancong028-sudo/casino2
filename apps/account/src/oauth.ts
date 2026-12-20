import { createHmac, timingSafeEqual } from "node:crypto";
import { requireEnv } from "@casino/shared";
import { AuthError } from "./errors.js";

export type OAuthProfile = {
  provider: string;
  subject: string;
  email?: string;
  displayName?: string;
};

export type OAuthProvider = {
  name: string;
  configured(): boolean;
  verify(token: string): Promise<OAuthProfile>;
};

type FetchLike = typeof fetch;

let oauthFetch: FetchLike = fetch;

export function setOAuthFetch(next: FetchLike): void {
  oauthFetch = next;
}

export function resetOAuthFetch(): void {
  oauthFetch = fetch;
}

function envValue(name: string): string {
  return (process.env[name] ?? "").trim();
}

function stubEnabled(): boolean {
  return process.env.OAUTH_STUB_ENABLED === "true" && process.env.NODE_ENV === "test";
}

function stubSecret(): string {
  return requireEnv("JWT_SECRET", "dev-only-change-me-use-32-chars-min");
}

export function mintStubOAuthToken(profile: {
  sub: string;
  email?: string;
  displayName?: string;
}): string {
  const payload = Buffer.from(JSON.stringify(profile), "utf8").toString("base64url");
  const signature = createHmac("sha256", stubSecret()).update(payload).digest("base64url");
  return `stub.${payload}.${signature}`;
}

function signaturesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function notConfigured(provider: string): AuthError {
  return new AuthError(
    "OAUTH_PROVIDER_NOT_CONFIGURED",
    `${provider} OAuth credentials are not configured`,
    503
  );
}

function invalidToken(): AuthError {
  return new AuthError("INVALID_OAUTH_TOKEN", "OAuth token is invalid", 401);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    throw invalidToken();
  }
}

export class StubOAuthProvider implements OAuthProvider {
  readonly name = "stub";

  configured(): boolean {
    return stubEnabled();
  }

  async verify(token: string): Promise<OAuthProfile> {
    if (!stubEnabled()) {
      throw new AuthError("OAUTH_PROVIDER_UNKNOWN", "OAuth provider is not supported", 400);
    }
    const parts = (token ?? "").split(".");
    if (parts.length !== 3 || parts[0] !== "stub") {
      throw invalidToken();
    }
    const [, payload, signature] = parts;
    const expected = createHmac("sha256", stubSecret()).update(payload).digest("base64url");
    if (!signaturesMatch(signature, expected)) {
      throw invalidToken();
    }
    let parsed: { sub?: string; email?: string; displayName?: string };
    try {
      parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        sub?: string;
        email?: string;
        displayName?: string;
      };
    } catch {
      throw invalidToken();
    }
    if (!parsed.sub || parsed.sub.length > 128) {
      throw invalidToken();
    }
    return {
      provider: this.name,
      subject: parsed.sub,
      email: parsed.email,
      displayName: parsed.displayName
    };
  }
}

export class GoogleOAuthProvider implements OAuthProvider {
  readonly name = "google";

  configured(): boolean {
    return Boolean(envValue("GOOGLE_OAUTH_CLIENT_ID") && envValue("GOOGLE_OAUTH_CLIENT_SECRET"));
  }

  async verify(token: string): Promise<OAuthProfile> {
    if (!this.configured()) throw notConfigured("Google");
    if (!token?.trim()) throw invalidToken();

    const clientId = envValue("GOOGLE_OAUTH_CLIENT_ID");
    const tokenInfoUrl =
      envValue("GOOGLE_OAUTH_TOKENINFO_URL") || "https://oauth2.googleapis.com/tokeninfo";
    const url = new URL(tokenInfoUrl);
    url.searchParams.set("id_token", token.trim());

    let response: Response;
    try {
      response = await oauthFetch(url, { method: "GET" });
    } catch {
      throw invalidToken();
    }
    if (!response.ok) throw invalidToken();

    const body = await readJson(response);
    const audience = String(body.aud ?? "");
    const issuer = String(body.iss ?? "");
    const subject = String(body.sub ?? "");
    const expires = Number(body.exp ?? 0);
    if (audience !== clientId) throw invalidToken();
    if (issuer !== "accounts.google.com" && issuer !== "https://accounts.google.com") {
      throw invalidToken();
    }
    if (!subject || subject.length > 128) throw invalidToken();
    if (expires && expires * 1000 <= Date.now()) throw invalidToken();

    return {
      provider: this.name,
      subject,
      email: body.email ? String(body.email) : undefined,
      displayName: body.name ? String(body.name) : undefined
    };
  }
}

export class FacebookOAuthProvider implements OAuthProvider {
  readonly name = "facebook";

  configured(): boolean {
    return Boolean(envValue("FACEBOOK_APP_ID") && envValue("FACEBOOK_APP_SECRET"));
  }

  async verify(token: string): Promise<OAuthProfile> {
    if (!this.configured()) throw notConfigured("Facebook");
    if (!token?.trim()) throw invalidToken();

    const appId = envValue("FACEBOOK_APP_ID");
    const appSecret = envValue("FACEBOOK_APP_SECRET");
    const graphBase = envValue("FACEBOOK_GRAPH_URL") || "https://graph.facebook.com";

    const debugUrl = new URL("/debug_token", graphBase.endsWith("/") ? graphBase : `${graphBase}/`);
    debugUrl.searchParams.set("input_token", token.trim());
    debugUrl.searchParams.set("access_token", `${appId}|${appSecret}`);

    let debugResponse: Response;
    try {
      debugResponse = await oauthFetch(debugUrl, { method: "GET" });
    } catch {
      throw invalidToken();
    }
    if (!debugResponse.ok) throw invalidToken();
    const debugBody = await readJson(debugResponse);
    const debugData = (debugBody.data ?? {}) as Record<string, unknown>;
    if (debugData.is_valid !== true) throw invalidToken();
    if (String(debugData.app_id ?? "") !== appId) throw invalidToken();
    const subject = String(debugData.user_id ?? "");
    if (!subject || subject.length > 128) throw invalidToken();

    const meUrl = new URL("/me", graphBase.endsWith("/") ? graphBase : `${graphBase}/`);
    meUrl.searchParams.set("fields", "id,name,email");
    meUrl.searchParams.set("access_token", token.trim());

    let meResponse: Response;
    try {
      meResponse = await oauthFetch(meUrl, { method: "GET" });
    } catch {
      throw invalidToken();
    }
    if (!meResponse.ok) throw invalidToken();
    const me = await readJson(meResponse);
    if (String(me.id ?? "") !== subject) throw invalidToken();

    return {
      provider: this.name,
      subject,
      email: me.email ? String(me.email) : undefined,
      displayName: me.name ? String(me.name) : undefined
    };
  }
}

const googleProvider = new GoogleOAuthProvider();
const facebookProvider = new FacebookOAuthProvider();
const stubProvider = new StubOAuthProvider();

export function listOAuthProviders(): Array<{
  name: string;
  configured: boolean;
  clientId?: string;
}> {
  const listed: Array<{ name: string; configured: boolean; clientId?: string }> = [
    {
      name: "google",
      configured: googleProvider.configured(),
      ...(googleProvider.configured() ? { clientId: envValue("GOOGLE_OAUTH_CLIENT_ID") } : {})
    },
    {
      name: "facebook",
      configured: facebookProvider.configured(),
      ...(facebookProvider.configured() ? { clientId: envValue("FACEBOOK_APP_ID") } : {})
    }
  ];
  if (stubEnabled()) {
    listed.push({ name: "stub", configured: true });
  }
  return listed;
}

export function getOAuthProvider(name: string): OAuthProvider {
  if (name === "google") return googleProvider;
  if (name === "facebook") return facebookProvider;
  if (name === "stub" && stubEnabled()) return stubProvider;
  throw new AuthError("OAUTH_PROVIDER_UNKNOWN", "OAuth provider is not supported", 400);
}

export async function verifyOAuthToken(providerName: string, token: string): Promise<OAuthProfile> {
  const provider = getOAuthProvider(providerName);
  if (!provider.configured()) {
    throw notConfigured(providerName === "google" ? "Google" : providerName === "facebook" ? "Facebook" : providerName);
  }
  return provider.verify(token);
}
