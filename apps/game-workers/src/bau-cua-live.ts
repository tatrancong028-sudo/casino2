import { randomUUID } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { DbPool } from "@casino/shared";
import {
  BauCuaBetError,
  BauCuaBettingTable,
  BauCuaTableRegistry,
  createBauCuaSpotPublisher,
  type BauCuaBetLimits,
  type BauCuaBetResult,
  type BauCuaLedgerPort,
  type BauCuaPublicBoard,
  type BauCuaSpotPublisher,
  type BauCuaTableRecord
} from "./bau-cua-bets.js";
import type { BauCuaRng } from "./bau-cua.js";
import { redisUrl } from "./session-broadcast.js";

export const BAU_CUA_TABLE_KEY_PREFIX = "bau-cua:table:";
export const BAU_CUA_LOCK_KEY_PREFIX = "bau-cua:lock:";

export type BauCuaTables = {
  publicBoard: (tableId: string) => Promise<BauCuaPublicBoard>;
  placeBets: (
    tableId: string,
    input: { userId: string; spots: unknown; idempotencyKey: unknown }
  ) => Promise<BauCuaBetResult>;
  rebet: (
    tableId: string,
    input: { userId: string; idempotencyKey: unknown }
  ) => Promise<BauCuaBetResult>;
};

export type LiveBauCuaTables = BauCuaTables & {
  completeRound: (tableId: string) => Promise<BauCuaPublicBoard>;
  close: () => Promise<void>;
};

export type LiveBauCuaTablesOptions = {
  pool: DbPool;
  redisUrl?: string;
  limits?: Partial<BauCuaBetLimits>;
  ledger?: BauCuaLedgerPort;
  rng?: BauCuaRng;
  multiplierEnabled?: boolean;
  instanceId?: string;
};

function requireTableId(tableId: string): string {
  const id = tableId.trim();
  if (!id) {
    throw new BauCuaBetError("TABLE_NOT_FOUND", "Bầu Cua table not found", 404);
  }
  return id;
}

function tableKey(tableId: string): string {
  return `${BAU_CUA_TABLE_KEY_PREFIX}${tableId}`;
}

function lockKey(tableId: string): string {
  return `${BAU_CUA_LOCK_KEY_PREFIX}${tableId}`;
}

export function memoryBauCuaTables(registry: BauCuaTableRegistry): BauCuaTables {
  return {
    publicBoard: async (tableId) => registry.require(requireTableId(tableId)).publicBoard(),
    placeBets: async (tableId, input) => registry.require(requireTableId(tableId)).placeBets(input),
    rebet: async (tableId, input) => registry.require(requireTableId(tableId)).rebet(input)
  };
}

async function closeClient(client: RedisClientType): Promise<void> {
  if (!client.isOpen) return;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}

export async function startBauCuaLiveTables(
  options: LiveBauCuaTablesOptions
): Promise<LiveBauCuaTables> {
  const url = options.redisUrl ?? redisUrl();
  const redis = createClient({ url }) as RedisClientType;
  redis.on("error", (error) => {
    console.error("bau-cua table redis error", error);
  });
  await redis.connect();
  const publisher: BauCuaSpotPublisher = await createBauCuaSpotPublisher({
    url,
    instanceId: options.instanceId
  });

  function hydrate(record: BauCuaTableRecord): BauCuaBettingTable {
    return new BauCuaBettingTable({
      tableId: record.tableId,
      pool: options.pool,
      limits: options.limits,
      ledger: options.ledger,
      publisher,
      rng: options.rng,
      multiplierEnabled: record.multiplierEnabled,
      restore: record
    });
  }

  function fresh(tableId: string): BauCuaBettingTable {
    return new BauCuaBettingTable({
      tableId,
      pool: options.pool,
      limits: options.limits,
      ledger: options.ledger,
      publisher,
      rng: options.rng,
      multiplierEnabled: options.multiplierEnabled
    });
  }

  async function loadOrCreate(tableId: string): Promise<BauCuaBettingTable> {
    const raw = await redis.get(tableKey(tableId));
    if (raw) return hydrate(JSON.parse(raw) as BauCuaTableRecord);
    const created = fresh(tableId);
    const stored = await redis.set(tableKey(tableId), JSON.stringify(created.exportRecord()), {
      NX: true
    });
    if (stored) return created;
    const raced = await redis.get(tableKey(tableId));
    if (!raced) {
      throw new BauCuaBetError("TABLE_NOT_FOUND", "Bầu Cua table not found", 404);
    }
    return hydrate(JSON.parse(raced) as BauCuaTableRecord);
  }

  async function save(table: BauCuaBettingTable): Promise<void> {
    await redis.set(tableKey(table.tableId), JSON.stringify(table.exportRecord()));
  }

  async function withLock<T>(tableId: string, fn: () => Promise<T>): Promise<T> {
    const token = randomUUID();
    const key = lockKey(tableId);
    const deadline = Date.now() + 4_000;
    while (Date.now() < deadline) {
      const acquired = await redis.set(key, token, { NX: true, PX: 5_000 });
      if (acquired) {
        try {
          return await fn();
        } finally {
          const current = await redis.get(key);
          if (current === token) await redis.del(key);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new BauCuaBetError("LOCK_FAILED", "Bầu Cua table is busy", 409);
  }

  return {
    publicBoard: async (tableId) => {
      const id = requireTableId(tableId);
      return withLock(id, async () => {
        const table = await loadOrCreate(id);
        return table.publicBoard();
      });
    },
    placeBets: async (tableId, input) => {
      const id = requireTableId(tableId);
      return withLock(id, async () => {
        const table = await loadOrCreate(id);
        const result = await table.placeBets(input);
        await save(table);
        return result;
      });
    },
    rebet: async (tableId, input) => {
      const id = requireTableId(tableId);
      return withLock(id, async () => {
        const table = await loadOrCreate(id);
        const result = await table.rebet(input);
        await save(table);
        return result;
      });
    },
    completeRound: async (tableId) => {
      const id = requireTableId(tableId);
      return withLock(id, async () => {
        const table = await loadOrCreate(id);
        table.lock();
        table.reveal();
        table.payout();
        table.nextRound();
        await save(table);
        return table.publicBoard();
      });
    },
    close: async () => {
      await publisher.close();
      await closeClient(redis);
    }
  };
}

let liveTables: Promise<LiveBauCuaTables> | undefined;

export function getBauCuaLiveTables(pool: DbPool): Promise<LiveBauCuaTables> {
  liveTables ??= startBauCuaLiveTables({ pool });
  return liveTables;
}

export async function closeBauCuaLiveTables(): Promise<void> {
  const current = liveTables;
  liveTables = undefined;
  if (!current) return;
  const tables = await current;
  await tables.close();
}
