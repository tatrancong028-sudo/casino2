import pg from "pg";
import { AuditLog, withAudit, type AuditSink } from "./audit.js";
import { PgAuditLog } from "./audit-pg.js";
import { PgGameConfig, RedisGameConfigPublisher, type GameConfigPatch } from "./game-config.js";
import { PgPlayerDirectory, type CoinAdjustInput } from "./players.js";
import {
  assertPermission,
  isAdminRole,
  type AdminPrincipal,
  type AdminRole
} from "./rbac.js";

export type GameConfig = {
  maintenance: boolean;
  maxStakeXu: number;
};

export class AdminStore {
  readonly audit: AuditSink;
  readonly players: PgPlayerDirectory | null;
  readonly gameConfig: PgGameConfig | null;
  readonly #roles = new Map<string, AdminRole>();
  readonly #pool: pg.Pool | null;
  #config: GameConfig = { maintenance: false, maxStakeXu: 100_000 };

  constructor(
    audit: AuditSink = new AuditLog(),
    players: PgPlayerDirectory | null = null,
    gameConfig: PgGameConfig | null = null,
    pool: pg.Pool | null = null
  ) {
    this.audit = audit;
    this.players = players;
    this.gameConfig = gameConfig;
    this.#pool = pool;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): AdminStore {
    const connectionString = env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to persist admin audit rows");
    }
    const pool = new pg.Pool({ connectionString });
    const audit = new PgAuditLog(pool);
    const redis = env.REDIS_URL ? new RedisGameConfigPublisher(env.REDIS_URL) : null;
    return new AdminStore(
      audit,
      new PgPlayerDirectory(pool, audit),
      new PgGameConfig(pool, audit, redis),
      pool
    );
  }

  async hydrateRolesFromDb(): Promise<void> {
    if (!this.#pool) return;
    const result = await this.#pool.query<{ user_id: string; role: AdminRole }>(
      `SELECT user_id, role FROM casino.admin_roles`
    );
    for (const row of result.rows) {
      if (isAdminRole(row.role)) {
        this.#roles.set(row.user_id, row.role);
      }
    }
  }

  requirePlayers(): PgPlayerDirectory {
    if (!this.players) {
      const error = new Error("player directory is not configured") as Error & { statusCode: number };
      error.statusCode = 503;
      throw error;
    }
    return this.players;
  }

  requireGameConfig(): PgGameConfig {
    if (!this.gameConfig) {
      const error = new Error("game config store is not configured") as Error & { statusCode: number };
      error.statusCode = 503;
      throw error;
    }
    return this.gameConfig;
  }

  listGameConfigs(actor: AdminPrincipal) {
    return this.requireGameConfig().list(actor);
  }

  getGameConfig(actor: AdminPrincipal, gameCode: string) {
    return this.requireGameConfig().get(actor, gameCode);
  }

  listGameConfigVersions(actor: AdminPrincipal, gameCode: string) {
    return this.requireGameConfig().listVersions(actor, gameCode);
  }

  getGameConfigVersion(actor: AdminPrincipal, gameCode: string, version: number) {
    return this.requireGameConfig().getVersion(actor, gameCode, version);
  }

  patchGameConfig(actor: AdminPrincipal, gameCode: string, patch: GameConfigPatch) {
    return this.requireGameConfig().patch(actor, gameCode, patch);
  }

  rollbackGameConfig(
    actor: AdminPrincipal,
    gameCode: string,
    input: { version?: unknown; reason?: unknown }
  ) {
    return this.requireGameConfig().rollback(actor, gameCode, input);
  }

  reloadGameConfig(actor: AdminPrincipal, gameCode: string) {
    return this.requireGameConfig().reload(actor, gameCode);
  }

  searchPlayers(
    actor: AdminPrincipal,
    query: { id?: string; username?: string; ip?: string }
  ) {
    return this.requirePlayers().search(actor, query);
  }

  getPlayer(actor: AdminPrincipal, playerId: string) {
    return this.requirePlayers().get(actor, playerId);
  }

  playerHistory(actor: AdminPrincipal, playerId: string) {
    return this.requirePlayers().history(actor, playerId);
  }

  lockPlayer(actor: AdminPrincipal, playerId: string, reason: string) {
    return this.requirePlayers().lock(actor, playerId, reason);
  }

  unlockPlayer(actor: AdminPrincipal, playerId: string, reason: string) {
    return this.requirePlayers().unlock(actor, playerId, reason);
  }

  adjustPlayerCoins(actor: AdminPrincipal, playerId: string, input: CoinAdjustInput) {
    return this.requirePlayers().adjustCoins(actor, playerId, input);
  }

  seedRole(userId: string, role: AdminRole): void {
    this.#roles.set(userId, role);
  }

  principal(userId: string): AdminPrincipal | undefined {
    const role = this.#roles.get(userId);
    if (!role) return undefined;
    return { userId, role };
  }

  listRoles(): Array<{ userId: string; role: AdminRole }> {
    return [...this.#roles.entries()].map(([userId, role]) => ({ userId, role }));
  }

  async assignRole(
    actor: AdminPrincipal,
    userId: string,
    role: string
  ): Promise<{ userId: string; role: AdminRole }> {
    assertPermission(actor, "admin.roles.assign");
    if (!isAdminRole(role)) {
      const error = new Error("unknown admin role") as Error & { statusCode: number };
      error.statusCode = 400;
      throw error;
    }
    return withAudit(
      this.audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "admin.roles.assign",
        resourceType: "admin_role",
        resourceId: userId
      },
      () => {
        const current = this.#roles.get(userId);
        return current ? { userId, role: current } : null;
      },
      () => {
        this.#roles.set(userId, role);
        return { userId, role };
      },
      (result) => result,
      (beforeValue) => {
        if (beforeValue && typeof beforeValue === "object" && "role" in beforeValue) {
          this.#roles.set(userId, (beforeValue as { role: AdminRole }).role);
        } else {
          this.#roles.delete(userId);
        }
      }
    );
  }

  readConfig(actor: AdminPrincipal): GameConfig {
    assertPermission(actor, "game.config.read");
    return { ...this.#config };
  }

  async writeConfig(actor: AdminPrincipal, patch: Partial<GameConfig>): Promise<GameConfig> {
    assertPermission(actor, "game.config.write");
    return withAudit(
      this.audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "game.config.write",
        resourceType: "game_config",
        resourceId: "default"
      },
      () => ({ ...this.#config }),
      () => {
        if (typeof patch.maintenance === "boolean") {
          this.#config.maintenance = patch.maintenance;
        }
        if (typeof patch.maxStakeXu === "number") {
          if (!Number.isInteger(patch.maxStakeXu) || patch.maxStakeXu <= 0) {
            const error = new Error("maxStakeXu must be a positive integer") as Error & {
              statusCode: number;
            };
            error.statusCode = 400;
            throw error;
          }
          this.#config.maxStakeXu = patch.maxStakeXu;
        }
        return { ...this.#config };
      },
      (result) => result,
      (beforeValue) => {
        this.#config = { ...(beforeValue as GameConfig) };
      }
    );
  }

  async readAudit(actor: AdminPrincipal) {
    assertPermission(actor, "admin.audit.read");
    return this.audit.list();
  }

  supportPing(actor: AdminPrincipal): { ok: true; userId: string } {
    assertPermission(actor, "player.support");
    return { ok: true, userId: actor.userId };
  }

  riskPing(actor: AdminPrincipal): { ok: true; role: AdminRole } {
    assertPermission(actor, "risk.read");
    return { ok: true, role: actor.role };
  }
}
