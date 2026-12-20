import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { authenticateAccessToken, AuthError } from "@casino/account";
import { LedgerError } from "@casino/ledger";
import { createPool, health, type DbPool } from "@casino/shared";
import { createSessionBroadcaster, type SessionBroadcaster } from "./session-broadcast.js";
import {
  TaiXiuBetError,
  getTaiXiuTableBook,
  type TaiXiuTableBook,
  type TaiXiuTableSnapshot
} from "./tai-xiu-bets.js";

export type TaiXiuHttpOptions = {
  pool?: DbPool;
  book?: TaiXiuTableBook;
  redisUrl?: string;
  publish?: (snapshot: TaiXiuTableSnapshot) => Promise<void> | void;
};

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function bearerToken(req: IncomingMessage): string | undefined {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return undefined;
  return header.slice("Bearer ".length);
}

function tableRoute(url: string): { tableId: string; bets: boolean } | undefined {
  const path = url.split("?")[0] ?? "";
  const match = path.match(/^\/games\/tai-xiu\/tables\/([^/]+)(\/bets)?$/);
  if (!match) return undefined;
  return { tableId: decodeURIComponent(match[1] ?? ""), bets: Boolean(match[2]) };
}

export function publicTaiXiuPayload(snapshot: TaiXiuTableSnapshot): TaiXiuTableSnapshot {
  return snapshot;
}

export function createTaiXiuHttpServer(options: TaiXiuHttpOptions = {}): Server {
  const pool = options.pool ?? createPool();
  let broadcaster: SessionBroadcaster | undefined;
  const publish =
    options.publish ??
    (async (snapshot: TaiXiuTableSnapshot) => {
      if (!options.redisUrl && !process.env.REDIS_URL) return;
      broadcaster ??= await createSessionBroadcaster({ url: options.redisUrl });
      await broadcaster.publishTaiXiuSnapshot(publicTaiXiuPayload(snapshot));
    });
  const book = options.book ?? getTaiXiuTableBook(pool, publish);

  return createServer(async (req, res) => {
    try {
      const url = req.url ?? "/";
      if (req.method === "GET" && url === "/health") {
        send(res, 200, health("game-workers"));
        return;
      }

      const route = tableRoute(url);
      if (!route) {
        send(res, 404, { error: "NOT_FOUND" });
        return;
      }

      const claims = await authenticateAccessToken(pool, bearerToken(req));
      const table = book.getOrCreate(route.tableId);
      await table.tick();

      if (req.method === "GET" && !route.bets) {
        send(res, 200, publicTaiXiuPayload(table.snapshot()));
        return;
      }

      if (req.method === "POST" && route.bets) {
        const body = await readJson(req);
        const result = await table.placeBet({
          userId: claims.sub,
          side: body.side,
          amount: body.amount,
          idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined
        });
        send(res, 200, {
          bet: result.bet,
          wallet: result.wallet,
          table: publicTaiXiuPayload(result.table),
          replayed: result.replayed
        });
        return;
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof AuthError || error instanceof TaiXiuBetError || error instanceof LedgerError) {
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

export function gameWorkersUrl(fallback = "http://127.0.0.1:3003"): string {
  return process.env.GAME_WORKERS_URL ?? fallback;
}
