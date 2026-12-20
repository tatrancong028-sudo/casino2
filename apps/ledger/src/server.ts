import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPool, requireEnv } from "@casino/shared";
import { LedgerError } from "./errors.js";
import {
  getHealth,
  lockFunds,
  refund,
  runReconciliation,
  settleBatch,
  settleLoss,
  settleWin,
  startReconJob,
  unlockFunds,
  type BatchSettleItem
} from "./index.js";

const pool = createPool();
const port = Number(process.env.LEDGER_PORT ?? 3002);
const reconJob = startReconJob(pool);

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

function commandBase(body: Record<string, unknown>) {
  return {
    idempotencyKey: String(body.idempotencyKey ?? ""),
    userId: String(body.userId ?? ""),
    businessRef: String(body.businessRef ?? ""),
    actor: String(body.actor ?? "ledger")
  };
}

function parseBatchItems(value: unknown): BatchSettleItem[] {
  if (!Array.isArray(value)) {
    throw new LedgerError("BATCH_EMPTY", "items must be an array");
  }
  return value.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      idempotencyKey: String(row.idempotencyKey ?? ""),
      userId: String(row.userId ?? ""),
      businessRef: String(row.businessRef ?? ""),
      outcome: String(row.outcome ?? "") as BatchSettleItem["outcome"],
      amount: row.amount,
      stake: row.stake,
      payout: row.payout
    };
  });
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      send(res, 200, getHealth());
      return;
    }

    if (req.method === "GET" && req.url === "/internal/ledger/recon") {
      send(res, 200, await runReconciliation(pool));
      return;
    }

    if (req.method !== "POST" || !req.url) {
      send(res, 404, { error: "NOT_FOUND" });
      return;
    }

    const body = await readJson(req);
    const base = commandBase(body);

    if (req.url === "/internal/ledger/lock") {
      send(res, 200, await lockFunds(pool, { ...base, amount: body.amount }));
      return;
    }
    if (req.url === "/internal/ledger/refund" || req.url === "/internal/ledger/unlock") {
      const fn = req.url.endsWith("/unlock") ? unlockFunds : refund;
      send(res, 200, await fn(pool, { ...base, amount: body.amount }));
      return;
    }
    if (req.url === "/internal/ledger/settle") {
      const outcome = String(body.outcome ?? "");
      if (outcome === "loss") {
        send(res, 200, await settleLoss(pool, { ...base, amount: body.amount ?? body.stake }));
        return;
      }
      if (outcome === "win") {
        send(res, 200, await settleWin(pool, { ...base, stake: body.stake, payout: body.payout }));
        return;
      }
      send(res, 400, { error: "INVALID_OUTCOME" });
      return;
    }
    if (req.url === "/internal/ledger/settle-batch") {
      send(
        res,
        200,
        await settleBatch(pool, {
          actor: String(body.actor ?? "ledger"),
          gameCode: body.gameCode ? String(body.gameCode) : undefined,
          chunkSize: body.chunkSize === undefined ? undefined : Number(body.chunkSize),
          items: parseBatchItems(body.items)
        })
      );
      return;
    }
    if (req.url === "/internal/ledger/recon") {
      send(res, 200, await runReconciliation(pool));
      return;
    }

    send(res, 404, { error: "NOT_FOUND" });
  } catch (error) {
    if (error instanceof LedgerError) {
      send(res, error.status, { error: error.code, message: error.message });
      return;
    }
    send(res, 500, { error: "INTERNAL", message: error instanceof Error ? error.message : "error" });
  }
});

function shutdown() {
  reconJob.stop();
  server.close();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(port, () => {
  requireEnv("DATABASE_URL", "postgres://casino:casino@localhost:5432/casino");
  console.log(`ledger listening on ${port}`);
});
