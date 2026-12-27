import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { health } from "@casino/shared";
import { adminBindFromEnv } from "./bind.js";
import type { AdminStore } from "./store.js";
import type { AdminPrincipal } from "./rbac.js";
import { LottoAdminService } from "./lotto-admin.js";
import { isLottoProduct, type LottoProduct } from "@casino/shared";
import { serveAdminUi } from "./ui.js";

export const ADMIN_PATH_PREFIX = "/admin";

type Json = Record<string, unknown>;

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(payload);
}

async function readJson(req: IncomingMessage): Promise<Json> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  return JSON.parse(raw) as Json;
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Identity on this branch: internal bearer token + admin user id.
 * Player JWT from CORE-T06 is not on this branch (PR #5).
 */
export async function resolveAdmin(
  req: IncomingMessage,
  store: AdminStore,
  internalToken: string
): Promise<AdminPrincipal> {
  const auth = header(req, "authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  if (!internalToken || token !== internalToken) {
    const error = new Error("admin internal token required") as Error & { statusCode: number };
    error.statusCode = 401;
    throw error;
  }
  const userId = header(req, "x-admin-user-id");
  if (!userId) {
    const error = new Error("X-Admin-User-Id required") as Error & { statusCode: number };
    error.statusCode = 401;
    throw error;
  }
  const principal = await store.resolvePrincipal(userId);
  if (!principal) {
    const error = new Error("user is not an admin") as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
  return principal;
}

export async function handleAdminRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: AdminStore,
  internalToken: string,
  lotto: LottoAdminService
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://admin.internal");
  const method = req.method ?? "GET";

  try {
    if (method === "GET" && url.pathname === "/health") {
      send(res, 200, health("backoffice"));
      return;
    }

    if (await serveAdminUi(req, res, url.pathname)) {
      return;
    }

    if (!url.pathname.startsWith(ADMIN_PATH_PREFIX)) {
      send(res, 404, { error: "not found" });
      return;
    }

    const actor = await resolveAdmin(req, store, internalToken);

    if (method === "GET" && url.pathname === "/admin/me") {
      send(res, 200, actor);
      return;
    }
    if (method === "GET" && url.pathname === "/admin/roles") {
      if (actor.role !== "SUPER_ADMIN" && actor.role !== "OPERATOR") {
        send(res, 403, { error: "forbidden" });
        return;
      }
      await store.loadRoles();
      send(res, 200, { roles: store.listRoles() });
      return;
    }
    if (method === "POST" && url.pathname === "/admin/roles/assign") {
      const body = await readJson(req);
      const result = await store.assignRole(actor, String(body.userId ?? ""), String(body.role ?? ""));
      send(res, 200, result);
      return;
    }
    if (method === "GET" && url.pathname === "/admin/audit") {
      send(res, 200, { entries: await store.readAudit(actor) });
      return;
    }
    if (method === "GET" && url.pathname === "/admin/config") {
      send(res, 200, store.readConfig(actor));
      return;
    }
    if (method === "PATCH" && url.pathname === "/admin/config") {
      const body = await readJson(req);
      send(res, 200, await store.writeConfig(actor, body));
      return;
    }
    if (method === "GET" && url.pathname === "/admin/support/ping") {
      send(res, 200, store.supportPing(actor));
      return;
    }
    if (method === "GET" && url.pathname === "/admin/risk/ping") {
      send(res, 200, store.riskPing(actor));
      return;
    }
    if (method === "GET" && url.pathname === "/admin/lotto/results") {
      const product = url.searchParams.get("product") ?? undefined;
      const periodKey = url.searchParams.get("periodKey") ?? undefined;
      if (product && !isLottoProduct(product)) {
        send(res, 400, { error: "unknown lotto product" });
        return;
      }
      send(res, 200, {
        results: await lotto.list(actor, {
          product: product as LottoProduct | undefined,
          periodKey
        })
      });
      return;
    }
    if (method === "POST" && url.pathname === "/admin/lotto/results/enter") {
      const body = await readJson(req);
      send(
        res,
        200,
        await lotto.enter(actor, {
          product: String(body.product ?? ""),
          periodKey: String(body.periodKey ?? ""),
          station: body.station === undefined ? undefined : String(body.station),
          prizes: body.prizes
        })
      );
      return;
    }
    if (method === "POST" && url.pathname === "/admin/lotto/results/sync") {
      const body = await readJson(req);
      send(
        res,
        200,
        await lotto.sync(actor, {
          product: String(body.product ?? ""),
          periodKey: String(body.periodKey ?? ""),
          station: body.station === undefined ? undefined : String(body.station),
          prizes: body.prizes,
          sourceRef: body.sourceRef === undefined ? undefined : String(body.sourceRef)
        })
      );
      return;
    }
    if (method === "POST" && url.pathname === "/admin/lotto/results/approve") {
      const body = await readJson(req);
      send(
        res,
        200,
        await lotto.approve(actor, {
          product: String(body.product ?? ""),
          periodKey: String(body.periodKey ?? ""),
          station: body.station === undefined ? undefined : String(body.station)
        })
      );
      return;
    }

    if (method === "GET" && url.pathname === "/admin/games") {
      send(res, 200, await store.listGameConfigs(actor));
      return;
    }

    const gameMatch = url.pathname.match(
      /^\/admin\/games\/([^/]+)(?:\/(versions|rollback|reload)(?:\/([^/]+))?)?$/
    );
    if (gameMatch) {
      const gameCode = decodeURIComponent(gameMatch[1] ?? "");
      const action = gameMatch[2];
      const versionParam = gameMatch[3];
      if (method === "GET" && !action) {
        send(res, 200, await store.getGameConfig(actor, gameCode));
        return;
      }
      if (method === "PATCH" && !action) {
        const body = await readJson(req);
        send(res, 200, await store.patchGameConfig(actor, gameCode, body));
        return;
      }
      if (method === "GET" && action === "versions" && !versionParam) {
        send(res, 200, await store.listGameConfigVersions(actor, gameCode));
        return;
      }
      if (method === "GET" && action === "versions" && versionParam) {
        const version = Number(versionParam);
        send(res, 200, await store.getGameConfigVersion(actor, gameCode, version));
        return;
      }
      if (method === "POST" && action === "rollback") {
        const body = await readJson(req);
        send(res, 200, await store.rollbackGameConfig(actor, gameCode, body));
        return;
      }
      if (method === "POST" && action === "reload") {
        send(res, 200, await store.reloadGameConfig(actor, gameCode));
        return;
      }
    }

    if (method === "GET" && url.pathname === "/admin/players") {
      send(
        res,
        200,
        await store.searchPlayers(actor, {
          id: url.searchParams.get("id") ?? undefined,
          username: url.searchParams.get("username") ?? undefined,
          ip: url.searchParams.get("ip") ?? undefined,
          status: url.searchParams.get("status") ?? undefined,
          createdFrom: url.searchParams.get("createdFrom") ?? undefined,
          createdTo: url.searchParams.get("createdTo") ?? undefined,
          minAvailable: url.searchParams.get("minAvailable") ?? undefined,
          maxAvailable: url.searchParams.get("maxAvailable") ?? undefined
        })
      );
      return;
    }

    const playerMatch = url.pathname.match(
      /^\/admin\/players\/([^/]+)(?:\/(history|ledger|lock|unlock|coins))?$/
    );
    if (playerMatch) {
      const playerId = decodeURIComponent(playerMatch[1] ?? "");
      const action = playerMatch[2];
      if (method === "GET" && !action) {
        send(res, 200, await store.getPlayer(actor, playerId));
        return;
      }
      if (method === "GET" && action === "history") {
        send(res, 200, await store.playerHistory(actor, playerId));
        return;
      }
      if (method === "GET" && action === "ledger") {
        send(res, 200, await store.playerLedger(actor, playerId));
        return;
      }
      if (method === "POST" && action === "lock") {
        const body = await readJson(req);
        send(res, 200, await store.lockPlayer(actor, playerId, String(body.reason ?? "")));
        return;
      }
      if (method === "POST" && action === "unlock") {
        const body = await readJson(req);
        send(res, 200, await store.unlockPlayer(actor, playerId, String(body.reason ?? "")));
        return;
      }
      if (method === "POST" && action === "coins") {
        const body = await readJson(req);
        const headerKey = header(req, "idempotency-key");
        send(
          res,
          200,
          await store.adjustPlayerCoins(actor, playerId, {
            direction: String(body.direction ?? ""),
            amount: body.amount,
            idempotencyKey: String(body.idempotencyKey ?? headerKey ?? ""),
            reason: String(body.reason ?? ""),
            currency: body.currency === undefined ? undefined : String(body.currency)
          })
        );
        return;
      }
    }

    send(res, 404, { error: "not found" });
  } catch (error) {
    const status =
      typeof error === "object" && error && "statusCode" in error
        ? Number((error as { statusCode: number }).statusCode)
        : 500;
    const message = error instanceof Error ? error.message : "error";
    send(res, status, { error: message });
  }
}

export function createAdminServer(
  store: AdminStore,
  internalToken: string,
  lotto: LottoAdminService = new LottoAdminService(store)
): Server {
  return createServer((req, res) => {
    void handleAdminRequest(req, res, store, internalToken, lotto);
  });
}

export function listenAdminServer(
  store: AdminStore,
  internalToken: string,
  env: NodeJS.ProcessEnv = process.env,
  lotto: LottoAdminService = new LottoAdminService(store)
): Promise<Server> {
  const { host, port } = adminBindFromEnv(env);
  const server = createAdminServer(store, internalToken, lotto);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}
