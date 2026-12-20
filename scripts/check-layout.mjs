import { access } from "node:fs/promises";
import { constants } from "node:fs";

const required = [
  "docs/hld.md",
  "docs/erd.md",
  "docs/ledger-spec.md",
  "docs/repo-layout.md",
  "docs/infra.md",
  "docs/auth-api.md",
  "docs/ws-gateway.md",
  "docs/ws-protocol.md",
  "docs/ws-sdk.md",
  "docs/ui-auth.md",
  "docs/ui-lobby.md",
  "docs/lobby-frontend.md",
  "docs/design-system.md",
  "prototype/auth/index.html",
  "prototype/lobby/index.html",
  "prototype/design-system/index.html",
  "apps/lobby/public/index.html",
  "apps/lobby/src/server.ts",
  "db/schema/001_core.sql",
  "db/postgres/postgresql.conf",
  "db/redis/redis.conf",
  "db/pgbouncer/pgbouncer.ini",
  "docker-compose.yml",
  "apps/api-gateway/src/index.ts",
  "apps/ws-gateway/src/index.ts",
  "apps/account/src/index.ts",
  "apps/ledger/src/index.ts",
  "apps/lobby/src/index.ts",
  "apps/event/src/index.ts",
  "apps/backoffice/src/index.ts",
  "apps/game-workers/src/index.ts",
  "packages/shared/src/index.ts",
  "packages/ws-sdk/src/index.ts",
  ".github/workflows/ci.yml"
];

const missing = [];
for (const path of required) {
  try {
    await access(path, constants.R_OK);
  } catch {
    missing.push(path);
  }
}

if (missing.length > 0) {
  console.error("Missing required repo paths:");
  for (const path of missing) console.error(`- ${path}`);
  process.exit(1);
}

console.log(`Layout check passed (${required.length} paths).`);
