import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { spawnSync } from "node:child_process";

const required = [
  "docs/staging.md",
  "docker-compose.staging.yml",
  "docker-compose.prod.yml",
  ".env.staging.example",
  ".env.production.example",
  "ops/backup/pg-backup.sh",
  "ops/backup/pg-restore.sh",
  "ops/backup/crontab.example",
  "ops/tls/gen-origin-dev-cert.sh",
  "infra/tls/README.md",
  "infra/nginx/nginx.conf",
  "infra/nginx/conf.d/casino.conf",
  "infra/cloudflare/ssl-tls.json",
  "infra/cloudflare/cache-rules.json",
  "infra/cloudflare/waf-custom-rules.json",
  "infra/cloudflare/rate-limit-rules.json",
  "infra/cloudflare/managed-waf.json",
  "infra/cloudflare/ddos.json",
  "db/postgres/postgresql.prod.conf"
];

const missing = [];
for (const path of required) {
  try {
    await access(path, constants.R_OK);
  } catch {
    missing.push(path);
  }
}

const jsonFiles = required.filter((path) => path.endsWith(".json"));
const parsed = {};
for (const path of jsonFiles) {
  try {
    parsed[path] = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    missing.push(`${path}:invalid-json:${error instanceof Error ? error.message : "error"}`);
  }
}

function mustInclude(path, text, tokens) {
  for (const token of tokens) {
    if (!text.includes(token)) missing.push(`${path}:${token}`);
  }
}

const staging = await readFile("docker-compose.staging.yml", "utf8");
mustInclude("docker-compose.staging.yml", staging, [
  "db-backup:",
  "origin-proxy:",
  "pg-backup.sh",
  "127.0.0.1:${POSTGRES_PORT:-5432}:5432",
  "postgres_backups:"
]);

const prod = await readFile("docker-compose.prod.yml", "utf8");
mustInclude("docker-compose.prod.yml", prod, [
  "db-backup:",
  "origin-proxy:",
  "archive_mode=on",
  "wal_archive:",
  "BACKUP_RETENTION_DAYS: ${BACKUP_RETENTION_DAYS:-30}"
]);

const backup = await readFile("ops/backup/pg-backup.sh", "utf8");
mustInclude("ops/backup/pg-backup.sh", backup, ["pg_dump", "pg_restore --list", "BACKUP_RETENTION_DAYS"]);
if (/PGPASSWORD=.+/.test(backup) || backup.includes("POSTGRES_PASSWORD=casino")) {
  missing.push("ops/backup/pg-backup.sh:hardcoded-secret");
}

const cache = parsed["infra/cloudflare/cache-rules.json"];
const cacheText = JSON.stringify(cache ?? {});
mustInclude("infra/cloudflare/cache-rules.json", cacheText, ["svg", "mp3", "ogg", "/design/assets/", "set_cache_settings"]);

const waf = parsed["infra/cloudflare/waf-custom-rules.json"];
const wafText = JSON.stringify(waf ?? {});
mustInclude("infra/cloudflare/waf-custom-rules.json", wafText, ["block", "managed_challenge", "../"]);

const managed = parsed["infra/cloudflare/managed-waf.json"];
const managedText = JSON.stringify(managed ?? {});
mustInclude("infra/cloudflare/managed-waf.json", managedText, [
  "77454fe2d30c4220b5701f6fdfb893ba",
  "efb7b8c949ac4650a09736fc376e9aee",
  "4814384a9e5d4991b9815dcfc25d2f1f"
]);

const ssl = parsed["infra/cloudflare/ssl-tls.json"];
if (ssl?.zone_settings?.ssl !== "strict") missing.push("infra/cloudflare/ssl-tls.json:ssl-strict");

const nginx = await readFile("infra/nginx/conf.d/casino.conf", "utf8");
mustInclude("infra/nginx/conf.d/casino.conf", nginx, [
  "ssl_certificate",
  "CF-Connecting-IP",
  "mp3",
  "/design/",
  "TLSv1.2"
]);

for (const envPath of [".env.staging.example", ".env.production.example"]) {
  const envText = await readFile(envPath, "utf8");
  if (/CLOUDFLARE_API_TOKEN=\S+/.test(envText) || envText.includes("BEGIN PRIVATE KEY")) {
    missing.push(`${envPath}:secret`);
  }
}

const gitignore = await readFile(".gitignore", "utf8");
mustInclude(".gitignore", gitignore, ["!.env.staging.example", "!.env.production.example", "infra/tls/*", "backups/"]);

for (const script of ["ops/backup/pg-backup.sh", "ops/backup/pg-restore.sh", "ops/tls/gen-origin-dev-cert.sh"]) {
  const result = spawnSync("sh", ["-n", script], { encoding: "utf8" });
  if (result.status !== 0) {
    missing.push(`${script}:sh-n:${result.stderr || result.stdout || "failed"}`);
  }
}

const docs = await readFile("docs/staging.md", "utf8");
mustInclude("docs/staging.md", docs, [
  "CORE-T52",
  "Full (strict)",
  "CDN",
  "WAF",
  "backup",
  "Cloudflare"
]);

if (missing.length > 0) {
  console.error("Staging/production check failed:");
  for (const token of missing) console.error(`- ${token}`);
  process.exit(1);
}

console.log("Staging/production check passed.");
