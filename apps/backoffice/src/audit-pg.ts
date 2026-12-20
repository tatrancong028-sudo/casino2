import pg from "pg";
import type { AuditRecord, AuditSink, AuditWrite } from "./audit.js";
import type { AdminRole } from "./rbac.js";

type AuditRow = {
  id: string;
  actor_user_id: string;
  actor_role: AdminRole;
  action: string;
  resource_type: string;
  resource_id: string;
  before_value: unknown;
  after_value: unknown;
  created_at: Date;
};

function mapRow(row: AuditRow): AuditRecord {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorRole: row.actor_role,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    beforeValue: row.before_value,
    afterValue: row.after_value,
    createdAt: row.created_at.toISOString()
  };
}

/** Persists every admin mutation into casino.admin_audit_log. */
export class PgAuditLog implements AuditSink {
  readonly #pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.#pool = pool;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): PgAuditLog {
    const connectionString = env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to persist admin audit rows");
    }
    return new PgAuditLog(new pg.Pool({ connectionString }));
  }

  async append(entry: AuditWrite): Promise<AuditRecord> {
    const result = await this.#pool.query<AuditRow>(
      `INSERT INTO casino.admin_audit_log (
         actor_user_id, actor_role, action, resource_type, resource_id,
         before_value, after_value
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
       RETURNING id, actor_user_id, actor_role, action, resource_type, resource_id,
                 before_value, after_value, created_at`,
      [
        entry.actorUserId,
        entry.actorRole,
        entry.action,
        entry.resourceType,
        entry.resourceId,
        JSON.stringify(entry.beforeValue ?? null),
        JSON.stringify(entry.afterValue ?? null)
      ]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("admin_audit_log insert returned no row");
    }
    return mapRow(row);
  }

  async list(): Promise<readonly AuditRecord[]> {
    const result = await this.#pool.query<AuditRow>(
      `SELECT id, actor_user_id, actor_role, action, resource_type, resource_id,
              before_value, after_value, created_at
         FROM casino.admin_audit_log
        ORDER BY created_at ASC, id ASC`
    );
    return result.rows.map(mapRow);
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }
}
