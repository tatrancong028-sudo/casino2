import type { IncomingMessage } from "node:http";

export function extractAccessToken(req: IncomingMessage): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    const token = header.slice("Bearer ".length).trim();
    if (token) return token;
  }

  const host = req.headers.host ?? "localhost";
  const url = new URL(req.url ?? "/", `http://${host}`);
  const queryToken = url.searchParams.get("token") ?? url.searchParams.get("access_token");
  return queryToken?.trim() || undefined;
}
