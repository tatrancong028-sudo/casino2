import { readFile } from "node:fs/promises";

const text = await readFile("docker-compose.yml", "utf8");
const required = ["postgres:", "redis:", "postgres:16", "redis:7", "healthcheck:"];
const missing = required.filter((token) => !text.includes(token));

if (missing.length > 0) {
  console.error("docker-compose.yml is missing:");
  for (const token of missing) console.error(`- ${token}`);
  process.exit(1);
}

console.log("Compose file check passed.");
