import assert from "node:assert/strict";
import test from "node:test";
import { PUBLIC_ROUTES, assertPublicRouteTable, isAdminPath } from "../src/public-api.ts";

test("player route table has no admin path", () => {
  assertPublicRouteTable(PUBLIC_ROUTES);
  assert.equal(PUBLIC_ROUTES.some((route) => route.includes("admin")), false);
  assert.equal(isAdminPath("/admin"), true);
  assert.equal(isAdminPath("/admin/roles"), true);
  assert.equal(isAdminPath("/admin/games"), true);
  assert.equal(isAdminPath("/health"), false);
});
