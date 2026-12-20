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
  "docs/session-fsm.md",
  "docs/pvp-rooms.md",
  "docs/deck.md",
  "docs/games/ba-cay.md",
  "docs/ba-cay-score.md",
  "docs/ba-cay-banker.md",
  "packages/shared/src/deck.ts",
  "packages/shared/src/ba-cay.ts",
  "packages/shared/test/ba-cay.test.ts",
  "apps/game-workers/src/ba-cay-banker.ts",
  "apps/game-workers/test/ba-cay-banker.test.ts",
  "docs/ui-auth.md",
  "docs/design-system.md",
  "prototype/auth/index.html",
  "prototype/design-system/index.html",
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
