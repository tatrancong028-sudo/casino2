import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const UI_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const DESIGN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "design");

const UI_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/index.html": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/app.css": { file: join(UI_ROOT, "app.css"), type: "text/css; charset=utf-8" },
  "/ui/app.js": { file: join(UI_ROOT, "app.js"), type: "text/javascript; charset=utf-8" },
  "/design/tokens.css": { file: join(DESIGN_ROOT, "tokens.css"), type: "text/css; charset=utf-8" }
};

export function isUiPath(pathname: string): boolean {
  return pathname in UI_FILES;
}

export async function serveAdminUi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if ((req.method ?? "GET") !== "GET" && (req.method ?? "GET") !== "HEAD") {
    return false;
  }
  const entry = UI_FILES[pathname];
  if (!entry) return false;
  const resolved = normalize(entry.file);
  const body = await readFile(resolved);
  res.writeHead(200, {
    "content-type": entry.type,
    "cache-control": "no-store"
  });
  res.end((req.method ?? "GET") === "HEAD" ? undefined : body);
  return true;
}
