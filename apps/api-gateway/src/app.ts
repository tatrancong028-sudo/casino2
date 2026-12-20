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
  getBauCuaRegistry,
  type BauCuaTableRegistry
} from "@casino/game-workers";
import { getHealth } from "./index.js";
import { bearerToken, clientIp, readJson, send } from "./http.js";

export type ApiServerOptions = {
  bauCua?: BauCuaTableRegistry;
};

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

export function createApiServer(pool: DbPool = createPool(), options: ApiServerOptions = {}) {
  const bauCua = options.bauCua ?? getBauCuaRegistry(pool);

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const path = requestPath(req.url);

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
        const table = bauCua.require(bauCuaRoute.tableId);

        if (req.method === "GET" && !bauCuaRoute.action) {
          send(res, 200, table.publicBoard());
          return;
        }

        if (req.method === "POST" && bauCuaRoute.action === "bets") {
          const body = await readJson(req);
          const result = await table.placeBets({
            userId: claims.sub,
            spots: body.spots,
            idempotencyKey: body.idempotencyKey
          });
          send(res, 200, result);
          return;
        }

        if (req.method === "POST" && bauCuaRoute.action === "rebet") {
          const body = await readJson(req);
          const result = await table.rebet({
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
