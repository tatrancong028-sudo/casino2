import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPool, type DbPool } from "@casino/shared";
import {
  AuthError,
  authenticateAccessToken,
  getHealth as accountHealth,
  login,
  refresh,
  register,
  revoke,
  verifyAccessToken
} from "@casino/account";
import { getHealth as ledgerHealth, LedgerError } from "@casino/ledger";
import {
  BauCuaBetError,
  getBauCuaLiveTables,
  memoryBauCuaTables,
  type BauCuaTableRegistry,
  type BauCuaTables
} from "@casino/game-workers";
import { getHealth } from "./index.js";
import { bearerToken, clientIp, readJson, send } from "./http.js";

export type ApiServerOptions = {
  bauCua?: BauCuaTableRegistry | BauCuaTables;
};

function isBauCuaTables(value: BauCuaTableRegistry | BauCuaTables): value is BauCuaTables {
  return typeof (value as BauCuaTables).publicBoard === "function";
}

function requestPath(url: string | undefined): string {
  return (url ?? "/").split("?")[0] ?? "/";
}

function bauCuaTableRoute(path: string): { tableId: string; action?: "bets" | "rebet" } | undefined {
  const match = /^\/games\/bau-cua\/tables\/([^/]+)(?:\/(bets|rebet))?$/.exec(path);
  if (!match) return undefined;
  return {
    tableId: decodeURIComponent(match[1] ?? ""),
    action: match[2] as "bets" | "rebet" | undefined
  };
}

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

export function createApiServer(pool: DbPool = createPool(), options: ApiServerOptions = {}) {
  const injected = options.bauCua;
  const bauCuaTables = async (): Promise<BauCuaTables> => {
    if (!injected) return getBauCuaLiveTables(pool);
    return isBauCuaTables(injected) ? injected : memoryBauCuaTables(injected);
  };

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const path = requestPath(req.url);

      if (path.startsWith("/games/tai-xiu/")) {
        await proxyTaiXiu(req, res, req.url ?? path);
        return;
      }

      if (req.method === "GET" && path === "/health") {
        send(res, 200, {
          ...getHealth(),
          account: accountHealth(),
          ledger: ledgerHealth()
        });
        return;
      }

      if (req.method === "POST" && path === "/auth/register") {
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

      if (req.method === "POST" && path === "/auth/login") {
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

      if (req.method === "POST" && path === "/auth/refresh") {
        const body = await readJson(req);
        send(res, 200, await refresh(pool, String(body.refreshToken ?? "")));
        return;
      }

      if (req.method === "POST" && path === "/auth/logout") {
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

      const bauCuaRoute = bauCuaTableRoute(path);
      if (bauCuaRoute) {
        const claims = await authenticateAccessToken(pool, bearerToken(req));
        const bauCua = await bauCuaTables();

        if (req.method === "GET" && !bauCuaRoute.action) {
          send(res, 200, await bauCua.publicBoard(bauCuaRoute.tableId));
          return;
        }

        if (req.method === "POST" && bauCuaRoute.action === "bets") {
          const body = await readJson(req);
          const result = await bauCua.placeBets(bauCuaRoute.tableId, {
            userId: claims.sub,
            spots: body.spots,
            idempotencyKey: body.idempotencyKey
          });
          send(res, 200, result);
          return;
        }

        if (req.method === "POST" && bauCuaRoute.action === "rebet") {
          const body = await readJson(req);
          const result = await bauCua.rebet(bauCuaRoute.tableId, {
            userId: claims.sub,
            idempotencyKey: body.idempotencyKey
          });
          send(res, 200, result);
          return;
        }
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof AuthError || error instanceof LedgerError || error instanceof BauCuaBetError) {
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
