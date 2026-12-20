import { AuditLog, withAudit } from "./audit.js";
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
  readonly audit = new AuditLog();
  readonly #roles = new Map<string, AdminRole>();
  #config: GameConfig = { maintenance: false, maxStakeXu: 100_000 };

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

  assignRole(actor: AdminPrincipal, userId: string, role: string): { userId: string; role: AdminRole } {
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
      (result) => result
    );
  }

  readConfig(actor: AdminPrincipal): GameConfig {
    assertPermission(actor, "game.config.read");
    return { ...this.#config };
  }

  writeConfig(actor: AdminPrincipal, patch: Partial<GameConfig>): GameConfig {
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
      (result) => result
    );
  }

  readAudit(actor: AdminPrincipal) {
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
