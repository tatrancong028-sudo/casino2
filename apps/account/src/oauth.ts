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
  verify(token: string): Promise<OAuthProfile>;
};

function stubEnabled(): boolean {
  return (process.env.OAUTH_STUB_ENABLED ?? "true") !== "false";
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

export class StubOAuthProvider implements OAuthProvider {
  readonly name = "stub";

  async verify(token: string): Promise<OAuthProfile> {
    if (!stubEnabled()) {
      throw new AuthError("OAUTH_PROVIDER_NOT_CONFIGURED", "Stub OAuth provider is disabled", 503);
    }
    const parts = (token ?? "").split(".");
    if (parts.length !== 3 || parts[0] !== "stub") {
      throw new AuthError("INVALID_OAUTH_TOKEN", "OAuth token is invalid", 401);
    }
    const [, payload, signature] = parts;
    const expected = createHmac("sha256", stubSecret()).update(payload).digest("base64url");
    if (!signaturesMatch(signature, expected)) {
      throw new AuthError("INVALID_OAUTH_TOKEN", "OAuth token is invalid", 401);
    }
    let parsed: { sub?: string; email?: string; displayName?: string };
    try {
      parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        sub?: string;
        email?: string;
        displayName?: string;
      };
    } catch {
      throw new AuthError("INVALID_OAUTH_TOKEN", "OAuth token is invalid", 401);
    }
    if (!parsed.sub || parsed.sub.length > 128) {
      throw new AuthError("INVALID_OAUTH_TOKEN", "OAuth token is invalid", 401);
    }
    return {
      provider: this.name,
      subject: parsed.sub,
      email: parsed.email,
      displayName: parsed.displayName
    };
  }
}

const providers = new Map<string, OAuthProvider>([["stub", new StubOAuthProvider()]]);

export function listOAuthProviders(): Array<{ name: string; configured: boolean }> {
  return [
    { name: "stub", configured: stubEnabled() },
    { name: "google", configured: false },
    { name: "facebook", configured: false }
  ];
}

export function getOAuthProvider(name: string): OAuthProvider {
  const provider = providers.get(name);
  if (!provider) {
    throw new AuthError("OAUTH_PROVIDER_UNKNOWN", "OAuth provider is not supported", 400);
  }
  return provider;
}

export async function verifyOAuthToken(providerName: string, token: string): Promise<OAuthProfile> {
  if (providerName === "google" || providerName === "facebook") {
    throw new AuthError(
      "OAUTH_PROVIDER_NOT_CONFIGURED",
      "Real OAuth provider credentials are not configured",
      503
    );
  }
  const provider = getOAuthProvider(providerName);
  return provider.verify(token);
}
