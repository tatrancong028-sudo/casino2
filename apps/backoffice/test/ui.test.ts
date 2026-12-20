import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import pg from "pg";
import { createAdminServer } from "../src/admin-api.ts";
import { PgAuditLog } from "../src/audit-pg.ts";
import { AdminStore } from "../src/store.ts";
import { PgPlayerDirectory } from "../src/players.ts";

const TOKEN = "internal-admin-token";
const databaseUrl = process.env.DATABASE_URL;

async function listen(server: ReturnType<typeof createServer>): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected TCP address");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}

test("backoffice serves the player admin UI without exposing admin APIs", async () => {
  const store = new AdminStore();
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);
  try {
    const page = await fetch(`${admin.url}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Quản lý người chơi/);
    assert.match(html, /Bộ lọc nâng cao/);
    assert.match(html, /Lịch sử ván bài/);
    assert.match(html, /Xu không đổi thành tiền thật/);

    const css = await fetch(`${admin.url}/ui/app.css`);
    assert.equal(css.status, 200);
    const js = await fetch(`${admin.url}/ui/app.js`);
    assert.equal(js.status, 200);
    const script = await js.text();
    assert.match(script, /\/admin\/players/);
    assert.match(script, /\/ledger/);
    assert.match(script, /\/history/);

    const denied = await fetch(`${admin.url}/admin/players?username=anyone`);
    assert.equal(denied.status, 401);
  } finally {
    await admin.close();
  }
});

test("admin API resolves roles from admin_roles when the process uses PostgreSQL", async (t) => {
  if (!databaseUrl) {
    t.skip("DATABASE_URL is required for admin role lookup");
    return;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  const suffix = `${Date.now()}`.slice(-8);
  const actorInsert = await pool.query<{ id: string }>(
    `INSERT INTO casino.users (username, display_name) VALUES ($1, $2) RETURNING id`,
    [`ui${suffix}`.slice(0, 32), "UI Admin"]
  );
  const actorId = actorInsert.rows[0]?.id;
  assert.ok(actorId);
  await pool.query(`INSERT INTO casino.admin_roles (user_id, role) VALUES ($1, 'CSKH')`, [actorId]);

  const audit = new PgAuditLog(pool);
  const store = new AdminStore(audit, new PgPlayerDirectory(pool, audit), pool);
  const server = createAdminServer(store, TOKEN);
  const admin = await listen(server);
  try {
    const me = await fetch(`${admin.url}/admin/me`, {
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "x-admin-user-id": actorId
      }
    });
    assert.equal(me.status, 200);
    const body = (await me.json()) as { userId: string; role: string };
    assert.equal(body.userId, actorId);
    assert.equal(body.role, "CSKH");
  } finally {
    await admin.close();
    await pool.query(`DELETE FROM casino.admin_roles WHERE user_id = $1`, [actorId]);
    await pool.query(`DELETE FROM casino.users WHERE id = $1`, [actorId]);
    await pool.end();
  }
});
