import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createAdminServer } from "../src/admin-api.ts";
import { assertInternalBindHost } from "../src/bind.ts";
import { ADMIN_ROLES, hasPermission } from "../src/rbac.ts";
import { AdminStore } from "../src/store.ts";
import { createPublicServer, PUBLIC_ROUTES, assertPublicRouteTable } from "../../api-gateway/src/public-api.ts";

const TOKEN = "internal-admin-token";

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

test("four admin roles exist with distinct write rights", () => {
  assert.deepEqual([...ADMIN_ROLES], [
    "SUPER_ADMIN",
    "OPERATOR",
    "CSKH",
    "RISK_ANALYST"
  ]);
  assert.equal(hasPermission("SUPER_ADMIN", "admin.roles.assign"), true);
  assert.equal(hasPermission("OPERATOR", "admin.roles.assign"), false);
  assert.equal(hasPermission("OPERATOR", "game.config.write"), true);
  assert.equal(hasPermission("CSKH", "player.support"), true);
  assert.equal(hasPermission("CSKH", "player.read"), true);
  assert.equal(hasPermission("CSKH", "player.lock"), true);
  assert.equal(hasPermission("CSKH", "player.coins.adjust"), false);
  assert.equal(hasPermission("CSKH", "game.config.write"), false);
  assert.equal(hasPermission("RISK_ANALYST", "risk.read"), true);
  assert.equal(hasPermission("RISK_ANALYST", "game.config.write"), false);
});

test("audit log stores before and after values for every change", async () => {
  const store = new AdminStore();
  store.seedRole("root", "SUPER_ADMIN");
  const actor = store.principal("root");
  assert.ok(actor);
  await store.assignRole(actor, "ops-1", "OPERATOR");
  await store.writeConfig(actor, { maintenance: true, maxStakeXu: 50_000 });

  const entries = await store.audit.list();
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0]?.beforeValue, null);
  assert.deepEqual(entries[0]?.afterValue, { userId: "ops-1", role: "OPERATOR" });
  assert.deepEqual(entries[1]?.beforeValue, { maintenance: false, maxStakeXu: 100_000 });
  assert.deepEqual(entries[1]?.afterValue, { maintenance: true, maxStakeXu: 50_000 });
});

test("CSKH cannot change game config or assign roles", async () => {
  const store = new AdminStore();
  store.seedRole("cskh", "CSKH");
  const actor = store.principal("cskh");
  assert.ok(actor);
  await assert.rejects(() => store.writeConfig(actor, { maintenance: true }), /lacks permission/);
  await assert.rejects(() => store.assignRole(actor, "x", "OPERATOR"), /lacks permission/);
  assert.equal((await store.audit.list()).length, 0);
});

test("admin API binds loopback and rejects a public wildcard", () => {
  assert.doesNotThrow(() => assertInternalBindHost("127.0.0.1"));
  assert.doesNotThrow(() => assertInternalBindHost("10.0.0.8"));
  assert.throws(() => assertInternalBindHost("0.0.0.0"), /internal interface/);
  assert.throws(() => assertInternalBindHost("::"), /internal interface/);
});

test("public player API does not mount admin routes", async () => {
  assertPublicRouteTable(PUBLIC_ROUTES);
  const server = createPublicServer();
  const { url, close } = await listen(server);
  try {
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    const admin = await fetch(`${url}/admin/roles`);
    assert.equal(admin.status, 404);
    const nested = await fetch(`${url}/admin/config`);
    assert.equal(nested.status, 404);
    const players = await fetch(`${url}/admin/players`);
    assert.equal(players.status, 404);
  } finally {
    await close();
  }
});

test("internal admin API enforces role checks", async () => {
  const store = new AdminStore();
  store.seedRole("risk", "RISK_ANALYST");
  store.seedRole("root", "SUPER_ADMIN");
  const server = createAdminServer(store, TOKEN);
  const { url, close } = await listen(server);
  try {
    const denied = await fetch(`${url}/admin/config`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        "x-admin-user-id": "risk"
      },
      body: JSON.stringify({ maintenance: true })
    });
    assert.equal(denied.status, 403);

    const allowed = await fetch(`${url}/admin/config`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        "x-admin-user-id": "root"
      },
      body: JSON.stringify({ maintenance: true })
    });
    assert.equal(allowed.status, 200);
    const body = (await allowed.json()) as { maintenance: boolean };
    assert.equal(body.maintenance, true);
    assert.equal((await store.audit.list()).length, 1);
  } finally {
    await close();
  }
});
