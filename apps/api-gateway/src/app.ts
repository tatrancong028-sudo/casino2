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
  XocDiaBetError,
  bindXocDiaLedger,
  doubleXocDiaBets,
  getBauCuaLiveTables,
  getOrCreateXocDiaTable,
  memoryBauCuaTables,
  placeXocDiaBet,
  publicXocDiaSnapshot,
  rebetXocDia,
  serializePublicXocDiaSnapshot,
  type BauCuaTableRegistry,
  type BauCuaTables
} from "@casino/game-workers";
import { getHealth } from "./index.js";
import { bearerToken, clientIp, readJson, send } from "./http.js";

export type ApiServerOptions = {
  bauCua?: BauCuaTableRegistry | BauCuaTables;
};

const XOC_DIA_TABLE = /^\/xoc-dia\/tables\/([^/]+)(?:\/(bets|rebet|x2))?$/;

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

async function requireUserId(req: IncomingMessage, pool: DbPool): Promise<string> {
  const token = bearerToken(req);
  if (!token) {
    throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
  }
  const claims = await authenticateAccessToken(pool, token);
  return claims.sub;
}

function tableIdFromMatch(raw: string): string {
  const tableId = decodeURIComponent(raw).trim();
  if (!tableId) {
    throw new XocDiaBetError("TABLE_NOT_FOUND", "tableId is required", { status: 404 });
  }
  return tableId;
}

export function createApiServer(pool: DbPool = createPool(), options: ApiServerOptions = {}) {
  bindXocDiaLedger(pool);
  const injected = options.bauCua;
  const bauCuaTables = async (): Promise<BauCuaTables> => {
    if (!injected) return getBauCuaLiveTables(pool);
    return isBauCuaTables(injected) ? injected : memoryBauCuaTables(injected);
  };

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

      const tableMatch = path.match(XOC_DIA_TABLE);
      if (tableMatch) {
        const tableId = tableIdFromMatch(tableMatch[1] ?? "");
        const action = tableMatch[2];
        getOrCreateXocDiaTable({ tableId });

        if (req.method === "GET" && !action) {
          publicXocDiaSnapshot(tableId);
          res.writeHead(200, { "content-type": "application/json" });
          res.end(serializePublicXocDiaSnapshot(tableId));
          return;
        }

        if (req.method === "POST" && action === "bets") {
          const userId = await requireUserId(req, pool);
          const body = await readJson(req);
          const result = await placeXocDiaBet(tableId, {
            userId,
            door: body.door,
            amount: body.amount,
            idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
            actor: userId
          });
          send(res, 200, result);
          return;
        }

        if (req.method === "POST" && action === "rebet") {
          const userId = await requireUserId(req, pool);
          const body = await readJson(req);
          send(
            res,
            200,
            await rebetXocDia(tableId, {
              userId,
              idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
              actor: userId
            })
          );
          return;
        }

        if (req.method === "POST" && action === "x2") {
          const userId = await requireUserId(req, pool);
          const body = await readJson(req);
          send(
            res,
            200,
            await doubleXocDiaBets(tableId, {
              userId,
              idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
              actor: userId
            })
          );
          return;
        }
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (
        error instanceof AuthError ||
        error instanceof LedgerError ||
        error instanceof BauCuaBetError ||
        error instanceof XocDiaBetError
      ) {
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
