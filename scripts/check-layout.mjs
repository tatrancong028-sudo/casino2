import { access } from "node:fs/promises";
import { constants } from "node:fs";

const required = [
  "docs/hld.md",
  "docs/erd.md",
  "docs/ledger-spec.md",
  "docs/repo-layout.md",
  "docs/infra.md",
  "docs/staging.md",
  "docs/auth-api.md",
  "docs/ws-gateway.md",
  "docs/ws-protocol.md",
  "docs/ws-reconnect.md",
  "docs/ws-sdk.md",
  "docs/ui-auth.md",
  "docs/design-system.md",
  "prototype/auth/index.html",
  "prototype/design-system/index.html",
  "db/schema/001_core.sql",
  "db/schema/003_lotto_periods.sql",
  "db/schema/004_lotto_tickets.sql",
  "docs/games/lo-de.md",
  "docs/lotto-periods.md",
  "docs/lotto-tickets.md",
  "docs/ui/lo-de.md",
  "prototype/games/lo-de/index.html",
  "prototype/games/lo-de/lo-de.js",
  "prototype/games/lo-de/lo-de.css",
  "db/postgres/postgresql.conf",
  "db/redis/redis.conf",
  "db/pgbouncer/pgbouncer.ini",
  "docker-compose.yml",
  "docker-compose.staging.yml",
  "docker-compose.prod.yml",
  "ops/backup/pg-backup.sh",
  "apps/api-gateway/src/index.ts",
  "apps/ws-gateway/src/index.ts",
  "apps/account/src/index.ts",
  "apps/ledger/src/index.ts",
  "apps/lobby/src/index.ts",
  "apps/event/src/index.ts",
  "apps/backoffice/src/index.ts",
  "apps/game-workers/src/index.ts",
  "packages/shared/src/index.ts",
  "packages/ws-client/src/index.ts",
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
