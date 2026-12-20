import { AuditLog, withAudit, type AuditSink } from "./audit.js";
import { PgAuditLog } from "./audit-pg.js";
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
  readonly #roles = new Map<string, AdminRole>();
  #config: GameConfig = { maintenance: false, maxStakeXu: 100_000 };

  constructor(audit: AuditSink = new AuditLog()) {
    this.audit = audit;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): AdminStore {
    return new AdminStore(PgAuditLog.fromEnv(env));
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
