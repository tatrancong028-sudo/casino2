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
  "docs/provably-fair.md",
  "docs/admin-rbac.md",
  "docs/lotto-periods.md",
  "packages/shared/src/csprng.ts",
  "packages/shared/src/provably-fair.ts",
  "packages/shared/src/deck.ts",
  "packages/shared/src/tien-len-combos.ts",
  "packages/shared/src/tien-len-rules.ts",
  "docs/deck.md",
  "docs/tien-len-combos.md",
  "docs/tien-len-rules.md",
  "docs/games/tien-len.md",
  "packages/shared/src/poker-eval.ts",
  "docs/poker-eval.md",
  "packages/shared/src/poker-pots.ts",
  "docs/poker-pots.md",
  "packages/shared/src/ba-cay.ts",
  "packages/shared/test/ba-cay.test.ts",
  "docs/ba-cay-score.md",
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
