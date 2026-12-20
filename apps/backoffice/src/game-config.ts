import pg from "pg";
import { createClient, type RedisClientType } from "redis";
import {
  GAME_CODES,
  GAME_CONFIG_RELOAD_CHANNEL,
  gameConfigRedisKey,
  type GameCode,
  type GameRuntimeConfig
} from "@casino/shared";
import { withAuditAsync, type AuditSink } from "./audit.js";
import { assertPermission, type AdminPrincipal } from "./rbac.js";

export type GameConfigSnapshot = {
  gameCode: GameCode;
  enabled: boolean;
  maintenance: boolean;
  limits: { minStakeXu: number; maxStakeXu: number };
  fees: { feeBps: number };
  payouts: { rewardBps: number };
  unit: "xu";
  publishedVersion: number | null;
  pendingVersion: number | null;
  published: GameRuntimeConfig | null;
  pending: GameConfigVersionRecord | null;
};

export type GameConfigVersionRecord = {
  gameCode: GameCode;
  version: number;
  enabled: boolean;
  maintenance: boolean;
  limits: { minStakeXu: number; maxStakeXu: number };
  fees: { feeBps: number };
  payouts: { rewardBps: number };
  unit: "xu";
  status: "pending" | "published" | "rolled_back" | "superseded";
  createdBy: string | null;
  createdAt: string;
  publishedAt: string | null;
};

export type GameConfigPatch = {
  enabled?: unknown;
  maintenance?: unknown;
  limits?: unknown;
  fees?: unknown;
  payouts?: unknown;
  minStakeXu?: unknown;
  maxStakeXu?: unknown;
  feeBps?: unknown;
  rewardBps?: unknown;
  currency?: unknown;
  unit?: unknown;
};

type LiveRow = {
  game_code: GameCode;
  enabled: boolean;
  maintenance: boolean;
  min_stake_xu: string;
  max_stake_xu: string;
  fee_bps: number;
  reward_bps: number;
  published_version: number | null;
  pending_version: number | null;
};

type VersionRow = {
  game_code: GameCode;
  version: number;
  enabled: boolean;
  maintenance: boolean;
  min_stake_xu: string;
  max_stake_xu: string;
  fee_bps: number;
  reward_bps: number;
  status: GameConfigVersionRecord["status"];
  created_by: string | null;
  created_at: Date;
  published_at: Date | null;
};

type ConfigFields = {
  enabled: boolean;
  maintenance: boolean;
  minStakeXu: number;
  maxStakeXu: number;
  feeBps: number;
  rewardBps: number;
};

function httpError(message: string, statusCode: number): Error & { statusCode: number } {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
}

function isGameCode(value: string): value is GameCode {
  return (GAME_CODES as readonly string[]).includes(value);
}

function asPositiveInt(value: unknown, field: string): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) {
    throw httpError(`${field} must be a positive integer xu amount`, 400);
  }
  return n;
}

function asFeeBps(value: unknown): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 10_000) {
    throw httpError("feeBps must be an integer from 0 to 10000", 400);
  }
  return n;
}

function asRewardBps(value: unknown): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 1_000_000) {
    throw httpError("rewardBps must be an integer from 0 to 1000000", 400);
  }
  return n;
}

function rejectRealMoney(patch: GameConfigPatch): void {
  if (patch.currency !== undefined && patch.currency !== "xu") {
    throw httpError("only virtual xu game config is allowed", 400);
  }
  if (patch.unit !== undefined && patch.unit !== "xu") {
    throw httpError("only virtual xu game config is allowed", 400);
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function fieldsFromVersion(row: VersionRow): ConfigFields {
  return {
    enabled: row.enabled,
    maintenance: row.maintenance,
    minStakeXu: Number(row.min_stake_xu),
    maxStakeXu: Number(row.max_stake_xu),
    feeBps: row.fee_bps,
    rewardBps: row.reward_bps
  };
}

function toRuntime(row: VersionRow, publishedAt: string | null): GameRuntimeConfig {
  return {
    gameCode: row.game_code,
    version: row.version,
    enabled: row.enabled,
    maintenance: row.maintenance,
    limits: {
      minStakeXu: Number(row.min_stake_xu),
      maxStakeXu: Number(row.max_stake_xu)
    },
    fees: { feeBps: row.fee_bps },
    payouts: { rewardBps: row.reward_bps },
    unit: "xu",
    publishedAt
  };
}

function mapVersion(row: VersionRow): GameConfigVersionRecord {
  return {
    gameCode: row.game_code,
    version: row.version,
    enabled: row.enabled,
    maintenance: row.maintenance,
    limits: {
      minStakeXu: Number(row.min_stake_xu),
      maxStakeXu: Number(row.max_stake_xu)
    },
    fees: { feeBps: row.fee_bps },
    payouts: { rewardBps: row.reward_bps },
    unit: "xu",
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    publishedAt: row.published_at ? row.published_at.toISOString() : null
  };
}

export class RedisGameConfigPublisher {
  readonly #url: string;
  #client: RedisClientType | null = null;

  constructor(url: string) {
    this.#url = url;
  }

  async #connect(): Promise<RedisClientType> {
    if (!this.#client) {
      const client = createClient({ url: this.#url }) as RedisClientType;
      client.on("error", () => {
        // Publish callers surface command failures.
      });
      await client.connect();
      this.#client = client;
    }
    return this.#client;
  }

  async get(gameCode: string): Promise<GameRuntimeConfig | null> {
    const client = await this.#connect();
    const raw = await client.get(gameConfigRedisKey(gameCode));
    if (!raw) return null;
    return JSON.parse(raw) as GameRuntimeConfig;
  }

  async publish(config: GameRuntimeConfig): Promise<void> {
    const client = await this.#connect();
    const payload = JSON.stringify(config);
    await client.set(gameConfigRedisKey(config.gameCode), payload);
    await client.publish(
      GAME_CONFIG_RELOAD_CHANNEL,
      JSON.stringify({ gameCode: config.gameCode, version: config.version })
    );
  }

  async close(): Promise<void> {
    if (this.#client) {
      await this.#client.quit();
      this.#client = null;
    }
  }
}

export class PgGameConfig {
  readonly #pool: pg.Pool;
  readonly #audit: AuditSink;
  readonly #redis: RedisGameConfigPublisher | null;

  constructor(pool: pg.Pool, audit: AuditSink, redis: RedisGameConfigPublisher | null) {
    this.#pool = pool;
    this.#audit = audit;
    this.#redis = redis;
  }

  redis(): RedisGameConfigPublisher | null {
    return this.#redis;
  }

  async list(actor: AdminPrincipal): Promise<{ games: GameConfigSnapshot[] }> {
    assertPermission(actor, "game.config.read");
    const games: GameConfigSnapshot[] = [];
    for (const code of GAME_CODES) {
      games.push(await this.#snapshot(code));
    }
    return { games };
  }

  async get(actor: AdminPrincipal, gameCode: string): Promise<GameConfigSnapshot> {
    assertPermission(actor, "game.config.read");
    return this.#snapshot(this.#requireGame(gameCode));
  }

  async listVersions(
    actor: AdminPrincipal,
    gameCode: string
  ): Promise<{ gameCode: GameCode; versions: GameConfigVersionRecord[] }> {
    assertPermission(actor, "game.config.read");
    const code = this.#requireGame(gameCode);
    const result = await this.#pool.query<VersionRow>(
      `SELECT game_code, version, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
              fee_bps, reward_bps, status, created_by, created_at, published_at
         FROM casino.game_config_versions
        WHERE game_code = $1
        ORDER BY version DESC`,
      [code]
    );
    return { gameCode: code, versions: result.rows.map(mapVersion) };
  }

  async getVersion(
    actor: AdminPrincipal,
    gameCode: string,
    version: number
  ): Promise<GameConfigVersionRecord> {
    assertPermission(actor, "game.config.read");
    const code = this.#requireGame(gameCode);
    if (!Number.isInteger(version) || version <= 0) {
      throw httpError("version must be a positive integer", 400);
    }
    const row = await this.#loadVersion(code, version);
    return mapVersion(row);
  }

  async patch(
    actor: AdminPrincipal,
    gameCode: string,
    patch: GameConfigPatch
  ): Promise<GameConfigSnapshot> {
    assertPermission(actor, "game.config.write");
    rejectRealMoney(patch);
    const code = this.#requireGame(gameCode);
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "game.config.write",
        resourceType: "game_config",
        resourceId: code
      },
      async () => this.#snapshot(code),
      async () => {
        await this.#createPendingVersion(actor.userId, code, patch);
        return this.#snapshot(code);
      },
      (result) => result,
      async (beforeValue) => {
        await this.#undoPending(code, beforeValue);
      }
    );
  }

  async rollback(
    actor: AdminPrincipal,
    gameCode: string,
    input: { version?: unknown; reason?: unknown }
  ): Promise<GameConfigSnapshot> {
    assertPermission(actor, "game.config.write");
    const code = this.#requireGame(gameCode);
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "game.config.rollback",
        resourceType: "game_config",
        resourceId: code
      },
      async () => this.#snapshot(code),
      async () => {
        if (input.version === undefined || input.version === null || input.version === "") {
          await this.#discardPending(code);
        } else {
          const version = asPositiveInt(input.version, "version");
          await this.#restoreVersionAsPending(actor.userId, code, version);
        }
        return this.#snapshot(code);
      },
      (result) => ({ ...result, reason: reason || null }),
      async (beforeValue) => {
        await this.#undoPending(code, beforeValue);
      }
    );
  }

  async reload(actor: AdminPrincipal, gameCode: string): Promise<GameConfigSnapshot> {
    assertPermission(actor, "game.config.write");
    if (!this.#redis) {
      throw httpError("REDIS_URL is required to hot-reload game config", 503);
    }
    const code = this.#requireGame(gameCode);
    return withAuditAsync(
      this.#audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "game.config.reload",
        resourceType: "game_config",
        resourceId: code
      },
      async () => this.#snapshot(code),
      async () => {
        const published = await this.#publishCurrent(code);
        await this.#redis!.publish(published);
        return this.#snapshot(code);
      },
      (result) => result,
      async (beforeValue) => {
        await this.#restorePublished(code, beforeValue);
      }
    );
  }

  #requireGame(gameCode: string): GameCode {
    const decoded = decodeURIComponent(gameCode);
    if (!isGameCode(decoded)) {
      throw httpError("unknown game code", 404);
    }
    return decoded;
  }

  async #snapshot(gameCode: GameCode): Promise<GameConfigSnapshot> {
    const live = await this.#loadLive(gameCode);
    const publishedRow =
      live.published_version === null
        ? null
        : await this.#loadVersion(gameCode, live.published_version);
    const pendingRow =
      live.pending_version === null ? null : await this.#loadVersion(gameCode, live.pending_version);
    return {
      gameCode,
      enabled: live.enabled,
      maintenance: live.maintenance,
      limits: {
        minStakeXu: Number(live.min_stake_xu),
        maxStakeXu: Number(live.max_stake_xu)
      },
      fees: { feeBps: live.fee_bps },
      payouts: { rewardBps: live.reward_bps },
      unit: "xu",
      publishedVersion: live.published_version,
      pendingVersion: live.pending_version,
      published: publishedRow
        ? toRuntime(
            publishedRow,
            publishedRow.published_at ? publishedRow.published_at.toISOString() : null
          )
        : null,
      pending: pendingRow ? mapVersion(pendingRow) : null
    };
  }

  async #loadLive(gameCode: GameCode): Promise<LiveRow> {
    const result = await this.#pool.query<LiveRow>(
      `SELECT game_code, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
              fee_bps, reward_bps, published_version, pending_version
         FROM casino.game_configs
        WHERE game_code = $1`,
      [gameCode]
    );
    const row = result.rows[0];
    if (!row) {
      throw httpError("game config is not seeded", 503);
    }
    return row;
  }

  async #loadVersion(gameCode: GameCode, version: number): Promise<VersionRow> {
    const result = await this.#pool.query<VersionRow>(
      `SELECT game_code, version, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
              fee_bps, reward_bps, status, created_by, created_at, published_at
         FROM casino.game_config_versions
        WHERE game_code = $1 AND version = $2`,
      [gameCode, version]
    );
    const row = result.rows[0];
    if (!row) {
      throw httpError("game config version not found", 404);
    }
    return row;
  }

  #mergePatch(base: ConfigFields, patch: GameConfigPatch): ConfigFields {
    const next = { ...base };
    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== "boolean") {
        throw httpError("enabled must be a boolean", 400);
      }
      next.enabled = patch.enabled;
    }
    if (patch.maintenance !== undefined) {
      if (typeof patch.maintenance !== "boolean") {
        throw httpError("maintenance must be a boolean", 400);
      }
      next.maintenance = patch.maintenance;
    }
    const limits = readObject(patch.limits);
    const fees = readObject(patch.fees);
    const payouts = readObject(patch.payouts);
    if (patch.minStakeXu !== undefined || limits?.minStakeXu !== undefined) {
      next.minStakeXu = asPositiveInt(patch.minStakeXu ?? limits?.minStakeXu, "minStakeXu");
    }
    if (patch.maxStakeXu !== undefined || limits?.maxStakeXu !== undefined) {
      next.maxStakeXu = asPositiveInt(patch.maxStakeXu ?? limits?.maxStakeXu, "maxStakeXu");
    }
    if (patch.feeBps !== undefined || fees?.feeBps !== undefined) {
      next.feeBps = asFeeBps(patch.feeBps ?? fees?.feeBps);
    }
    if (patch.rewardBps !== undefined || payouts?.rewardBps !== undefined) {
      next.rewardBps = asRewardBps(patch.rewardBps ?? payouts?.rewardBps);
    }
    if (next.maxStakeXu < next.minStakeXu) {
      throw httpError("maxStakeXu must be greater than or equal to minStakeXu", 400);
    }
    return next;
  }

  async #createPendingVersion(
    actorUserId: string,
    gameCode: GameCode,
    patch: GameConfigPatch
  ): Promise<void> {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const liveResult = await client.query<LiveRow>(
        `SELECT game_code, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
                fee_bps, reward_bps, published_version, pending_version
           FROM casino.game_configs
          WHERE game_code = $1
          FOR UPDATE`,
        [gameCode]
      );
      const live = liveResult.rows[0];
      if (!live) {
        throw httpError("game config is not seeded", 503);
      }
      const baseVersion = live.pending_version ?? live.published_version;
      if (baseVersion === null) {
        throw httpError("game config has no version to edit", 409);
      }
      const baseResult = await client.query<VersionRow>(
        `SELECT game_code, version, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
                fee_bps, reward_bps, status, created_by, created_at, published_at
           FROM casino.game_config_versions
          WHERE game_code = $1 AND version = $2`,
        [gameCode, baseVersion]
      );
      const baseRow = baseResult.rows[0];
      if (!baseRow) {
        throw httpError("game config version not found", 404);
      }
      const next = this.#mergePatch(fieldsFromVersion(baseRow), patch);
      const maxResult = await client.query<{ max: number | null }>(
        `SELECT MAX(version) AS max FROM casino.game_config_versions WHERE game_code = $1`,
        [gameCode]
      );
      const version = (maxResult.rows[0]?.max ?? 0) + 1;
      if (live.pending_version !== null) {
        await client.query(
          `UPDATE casino.game_config_versions
              SET status = 'superseded'
            WHERE game_code = $1 AND version = $2 AND status = 'pending'`,
          [gameCode, live.pending_version]
        );
      }
      await client.query(
        `INSERT INTO casino.game_config_versions (
           game_code, version, enabled, maintenance, min_stake_xu, max_stake_xu, fee_bps, reward_bps,
           status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)`,
        [
          gameCode,
          version,
          next.enabled,
          next.maintenance,
          next.minStakeXu,
          next.maxStakeXu,
          next.feeBps,
          next.rewardBps,
          actorUserId
        ]
      );
      await client.query(
        `UPDATE casino.game_configs
            SET pending_version = $2, updated_at = now()
          WHERE game_code = $1`,
        [gameCode, version]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async #discardPending(gameCode: GameCode): Promise<void> {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const liveResult = await client.query<LiveRow>(
        `SELECT game_code, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
                fee_bps, reward_bps, published_version, pending_version
           FROM casino.game_configs
          WHERE game_code = $1
          FOR UPDATE`,
        [gameCode]
      );
      const live = liveResult.rows[0];
      if (!live) {
        throw httpError("game config is not seeded", 503);
      }
      if (live.pending_version === null) {
        throw httpError("no pending game config version to roll back", 409);
      }
      await client.query(
        `UPDATE casino.game_config_versions
            SET status = 'rolled_back'
          WHERE game_code = $1 AND version = $2 AND status = 'pending'`,
        [gameCode, live.pending_version]
      );
      await client.query(
        `UPDATE casino.game_configs
            SET pending_version = NULL, updated_at = now()
          WHERE game_code = $1`,
        [gameCode]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async #restoreVersionAsPending(
    actorUserId: string,
    gameCode: GameCode,
    version: number
  ): Promise<void> {
    const source = await this.#loadVersion(gameCode, version);
    await this.#createPendingVersion(actorUserId, gameCode, {
      enabled: source.enabled,
      maintenance: source.maintenance,
      minStakeXu: Number(source.min_stake_xu),
      maxStakeXu: Number(source.max_stake_xu),
      feeBps: source.fee_bps,
      rewardBps: source.reward_bps
    });
  }

  async #publishCurrent(gameCode: GameCode): Promise<GameRuntimeConfig> {
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      const liveResult = await client.query<LiveRow>(
        `SELECT game_code, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
                fee_bps, reward_bps, published_version, pending_version
           FROM casino.game_configs
          WHERE game_code = $1
          FOR UPDATE`,
        [gameCode]
      );
      const live = liveResult.rows[0];
      if (!live) {
        throw httpError("game config is not seeded", 503);
      }
      const version = live.pending_version ?? live.published_version;
      if (version === null) {
        throw httpError("no game config version to reload", 409);
      }
      const versionResult = await client.query<VersionRow>(
        `SELECT game_code, version, enabled, maintenance, min_stake_xu::text, max_stake_xu::text,
                fee_bps, reward_bps, status, created_by, created_at, published_at
           FROM casino.game_config_versions
          WHERE game_code = $1 AND version = $2`,
        [gameCode, version]
      );
      const row = versionResult.rows[0];
      if (!row) {
        throw httpError("game config version not found", 404);
      }
      if (live.published_version !== null && live.published_version !== version) {
        await client.query(
          `UPDATE casino.game_config_versions
              SET status = 'superseded'
            WHERE game_code = $1 AND version = $2 AND status = 'published'`,
          [gameCode, live.published_version]
        );
      }
      const publishedAt = new Date();
      await client.query(
        `UPDATE casino.game_config_versions
            SET status = 'published', published_at = $3
          WHERE game_code = $1 AND version = $2`,
        [gameCode, version, publishedAt]
      );
      await client.query(
        `UPDATE casino.game_configs
            SET enabled = $2,
                maintenance = $3,
                min_stake_xu = $4,
                max_stake_xu = $5,
                fee_bps = $6,
                reward_bps = $7,
                published_version = $8,
                pending_version = NULL,
                updated_at = now()
          WHERE game_code = $1`,
        [
          gameCode,
          row.enabled,
          row.maintenance,
          Number(row.min_stake_xu),
          Number(row.max_stake_xu),
          row.fee_bps,
          row.reward_bps,
          version
        ]
      );
      await client.query("COMMIT");
      return toRuntime({ ...row, status: "published", published_at: publishedAt }, publishedAt.toISOString());
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async #undoPending(gameCode: GameCode, beforeValue: unknown): Promise<void> {
    if (!beforeValue || typeof beforeValue !== "object") return;
    const before = beforeValue as GameConfigSnapshot;
    const client = await this.#pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE casino.game_configs
            SET pending_version = $2, updated_at = now()
          WHERE game_code = $1`,
        [gameCode, before.pendingVersion]
      );
      if (before.pendingVersion !== null) {
        await client.query(
          `UPDATE casino.game_config_versions
              SET status = 'pending'
            WHERE game_code = $1 AND version = $2`,
          [gameCode, before.pendingVersion]
        );
      }
      await client.query(
        `UPDATE casino.game_config_versions
            SET status = 'rolled_back'
          WHERE game_code = $1
            AND status = 'pending'
            AND ($2::int IS NULL OR version <> $2)`,
        [gameCode, before.pendingVersion]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async #restorePublished(gameCode: GameCode, beforeValue: unknown): Promise<void> {
    if (!beforeValue || typeof beforeValue !== "object") return;
    const before = beforeValue as GameConfigSnapshot;
    await this.#pool.query(
      `UPDATE casino.game_configs
          SET enabled = $2,
              maintenance = $3,
              min_stake_xu = $4,
              max_stake_xu = $5,
              fee_bps = $6,
              reward_bps = $7,
              published_version = $8,
              pending_version = $9,
              updated_at = now()
        WHERE game_code = $1`,
      [
        gameCode,
        before.enabled,
        before.maintenance,
        before.limits.minStakeXu,
        before.limits.maxStakeXu,
        before.fees.feeBps,
        before.payouts.rewardBps,
        before.publishedVersion,
        before.pendingVersion
      ]
    );
    if (before.publishedVersion !== null) {
      await this.#pool.query(
        `UPDATE casino.game_config_versions
            SET status = 'published'
          WHERE game_code = $1 AND version = $2`,
        [gameCode, before.publishedVersion]
      );
    }
    if (before.pendingVersion !== null) {
      await this.#pool.query(
        `UPDATE casino.game_config_versions
            SET status = 'pending', published_at = NULL
          WHERE game_code = $1 AND version = $2`,
        [gameCode, before.pendingVersion]
      );
    }
    if (this.#redis && before.published) {
      await this.#redis.publish(before.published);
    }
  }
}
