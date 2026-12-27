import { access } from "node:fs/promises";
import { constants } from "node:fs";

const required = [
  "docs/hld.md",
  "docs/erd.md",
  "docs/ledger-spec.md",
  "docs/repo-layout.md",
  "docs/ui-auth.md",
  "docs/design-system.md",
  "prototype/auth/index.html",
  "prototype/design-system/index.html",
  "db/schema/001_core.sql",
  "db/schema/002_admin_rbac.sql",
  "db/schema/003_lotto_periods.sql",
  "db/schema/004_slot_free_spins.sql",
  "db/schema/004_lotto_results.sql",
  "db/schema/005_game_config.sql",
  "db/schema/006_game_payout.sql",
  "docs/provably-fair.md",
  "docs/admin-rbac.md",
  "docs/player-admin.md",
  "docs/player-admin-ui.md",
  "apps/backoffice/ui/index.html",
  "docs/game-config.md",
  "docs/backoffice-games.md",
  "apps/backoffice/public/index.html",
  "apps/backoffice/public/app.js",
  "apps/backoffice/public/app.css",
  "apps/backoffice/src/ui.ts",
  "docs/lotto-periods.md",
  "docs/lotto-draw.md",
  "packages/shared/src/csprng.ts",
  "packages/shared/src/provably-fair.ts",
  "packages/shared/src/lotto-prizes.ts",
  "packages/shared/src/lotto-results.ts",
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
