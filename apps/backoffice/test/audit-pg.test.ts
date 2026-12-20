import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { PgAuditLog } from "../src/audit-pg.ts";
import { AdminStore } from "../src/store.ts";

const databaseUrl = process.env.DATABASE_URL;

test("admin mutations persist before and after values in admin_audit_log", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for admin_audit_log persistence");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`;
  const actorInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [`sa_${suffix}`.slice(0, 32), "Super Admin"]
  );
  const targetInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name)
     VALUES ($1, $2)
     RETURNING id`,
    [`op_${suffix}`.slice(0, 32), "Operator"]
  );
  const actorId = actorInsert.rows[0]?.id;
  const targetId = targetInsert.rows[0]?.id;
  assert.ok(actorId);
  assert.ok(targetId);

  const audit = new PgAuditLog(pool);
  const store = new AdminStore(audit);
  store.seedRole(actorId, "SUPER_ADMIN");
  const actor = store.principal(actorId);
  assert.ok(actor);

  try {
    await store.assignRole(actor, targetId, "OPERATOR");
    await store.writeConfig(actor, { maintenance: true, maxStakeXu: 40_000 });

    const rows = await pool.query<{
      action: string;
      before_value: unknown;
      after_value: unknown;
    }>(
      `SELECT action, before_value, after_value
         FROM casino.admin_audit_log
        WHERE actor_user_id = $1
        ORDER BY created_at ASC, id ASC`,
      [actorId]
    );

    assert.equal(rows.rowCount, 2);
    assert.equal(rows.rows[0]?.action, "admin.roles.assign");
    assert.equal(rows.rows[0]?.before_value, null);
    assert.deepEqual(rows.rows[0]?.after_value, { userId: targetId, role: "OPERATOR" });
    assert.equal(rows.rows[1]?.action, "game.config.write");
    assert.deepEqual(rows.rows[1]?.before_value, { maintenance: false, maxStakeXu: 100_000 });
    assert.deepEqual(rows.rows[1]?.after_value, { maintenance: true, maxStakeXu: 40_000 });
  } finally {
    await pool.query(`DELETE FROM casino.admin_audit_log WHERE actor_user_id = $1`, [actorId]);
    await pool.query(`DELETE FROM casino.users WHERE id = ANY($1::uuid[])`, [[actorId, targetId]]);
    await pool.end();
  }
});
