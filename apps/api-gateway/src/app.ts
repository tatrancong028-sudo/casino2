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
import {
  LottoTicketError,
  cancelTicket,
  getTicket,
  listOpenPeriods,
  placeTicket
} from "@casino/game-workers";
import { getHealth } from "./index.js";
import { bearerToken, clientIp, readJson, send, sendCorsPreflight } from "./http.js";

async function requireUserId(req: IncomingMessage): Promise<string> {
  const token = bearerToken(req);
  if (!token) {
    throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
  }
  try {
    return (await verifyAccessToken(token)).sub;
  } catch {
    throw new AuthError("UNAUTHORIZED", "Access token is invalid", 401);
  }
}

function ticketIdFromPath(url: string, suffix = ""): string | undefined {
  const path = url.split("?")[0] ?? url;
  const pattern = suffix
    ? new RegExp(`^/lotto/tickets/([0-9a-fA-F-]{36})${suffix}$`)
    : /^\/lotto\/tickets\/([0-9a-fA-F-]{36})$/;
  return pattern.exec(path)?.[1];
}

export function createApiServer(pool: DbPool = createPool()) {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = req.url ?? "/";

      if (req.method === "OPTIONS") {
        sendCorsPreflight(res);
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

      if (req.method === "GET" && (url === "/lotto/periods" || url.startsWith("/lotto/periods?"))) {
        await requireUserId(req);
        send(res, 200, { periods: await listOpenPeriods(pool, new Date()) });
        return;
      }

      if (req.method === "POST" && url === "/lotto/tickets") {
        const userId = await requireUserId(req);
        const body = await readJson(req);
        const ticket = await placeTicket(pool, {
          userId,
          periodId: String(body.periodId ?? ""),
          station: body.station,
          idempotencyKey: String(body.idempotencyKey ?? ""),
          lines: body.lines
        });
        send(res, ticket.replayed ? 200 : 201, ticket);
        return;
      }

      const cancelId = req.method === "POST" ? ticketIdFromPath(url, "/cancel") : undefined;
      if (cancelId) {
        const userId = await requireUserId(req);
        send(res, 200, await cancelTicket(pool, { ticketId: cancelId, userId }));
        return;
      }

      const readId = req.method === "GET" ? ticketIdFromPath(url) : undefined;
      if (readId) {
        const userId = await requireUserId(req);
        send(res, 200, await getTicket(pool, readId, userId));
        return;
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof AuthError || error instanceof LedgerError || error instanceof LottoTicketError) {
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
