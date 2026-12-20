import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPool, type DbPool } from "@casino/shared";
import {
  AuthError,
  getHealth as accountHealth,
  login,
  refresh,
  register,
  revoke,
  verifyAccessToken
} from "@casino/account";
import { getHealth as ledgerHealth, LedgerError } from "@casino/ledger";
import { getHealth } from "./index.js";
import { bearerToken, clientIp, readJson, send } from "./http.js";

function gameWorkersUrl(): string {
  return process.env.GAME_WORKERS_URL ?? "http://127.0.0.1:3003";
}

async function proxyTaiXiu(req: IncomingMessage, res: ServerResponse, url: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const headers: Record<string, string> = {};
  if (typeof req.headers.authorization === "string") {
    headers.authorization = req.headers.authorization;
  }
  if (typeof req.headers["content-type"] === "string") {
    headers["content-type"] = req.headers["content-type"];
  }
  const upstream = await fetch(`${gameWorkersUrl()}${url}`, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks)
  });
  const text = await upstream.text();
  res.writeHead(upstream.status, { "content-type": "application/json" });
  res.end(text);
}

export function createApiServer(pool: DbPool = createPool()) {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = req.url ?? "/";

      if (url.startsWith("/games/tai-xiu/")) {
        await proxyTaiXiu(req, res, url);
        return;
      }

      if (req.method === "GET" && url === "/health") {
        send(res, 200, {
          ...getHealth(),
          account: accountHealth(),
          ledger: ledgerHealth()
        });
        return;
      }

      if (req.method === "POST" && url === "/auth/register") {
        const body = await readJson(req);
        const result = await register(pool, {
          username: body.username ? String(body.username) : undefined,
          email: body.email ? String(body.email) : undefined,
          phone: body.phone ? String(body.phone) : undefined,
          password: String(body.password ?? ""),
          ip: clientIp(req),
          userAgent: req.headers["user-agent"]
        });
        send(res, 201, result);
        return;
      }

      if (req.method === "POST" && url === "/auth/login") {
        const body = await readJson(req);
        const result = await login(pool, {
          identifier: String(body.identifier ?? body.username ?? ""),
          password: String(body.password ?? ""),
          ip: clientIp(req),
          userAgent: req.headers["user-agent"]
        });
        send(res, 200, result);
        return;
      }

      if (req.method === "POST" && url === "/auth/refresh") {
        const body = await readJson(req);
        send(res, 200, await refresh(pool, String(body.refreshToken ?? "")));
        return;
      }

      if (req.method === "POST" && url === "/auth/logout") {
        const body = await readJson(req);
        const access = bearerToken(req);
        let sessionId: string | undefined;
        if (access) {
          try {
            sessionId = (await verifyAccessToken(access)).sid;
          } catch {
            sessionId = undefined;
          }
        }
        send(
          res,
          200,
          await revoke(pool, {
            refreshToken: body.refreshToken ? String(body.refreshToken) : undefined,
            sessionId
          })
        );
        return;
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof AuthError || error instanceof LedgerError) {
        send(res, error.status, { error: error.code, message: error.message });
        return;
      }
      send(res, 500, {
        error: "INTERNAL",
        message: error instanceof Error ? error.message : "error"
      });
    }
  });
}
