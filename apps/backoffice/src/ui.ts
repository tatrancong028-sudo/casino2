import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const UI_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const DESIGN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "design");

const UI_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/index.html": { file: join(UI_ROOT, "index.html"), type: "text/html; charset=utf-8" },
  "/ui/app.css": { file: join(UI_ROOT, "app.css"), type: "text/css; charset=utf-8" },
  "/ui/app.js": { file: join(UI_ROOT, "app.js"), type: "text/javascript; charset=utf-8" },
  "/design/tokens.css": { file: join(DESIGN_ROOT, "tokens.css"), type: "text/css; charset=utf-8" },
  "/games": { file: join(PUBLIC_DIR, "index.html"), type: "text/html; charset=utf-8" },
  "/games/": { file: join(PUBLIC_DIR, "index.html"), type: "text/html; charset=utf-8" },
  "/games/index.html": { file: join(PUBLIC_DIR, "index.html"), type: "text/html; charset=utf-8" },
  "/games/app.css": { file: join(PUBLIC_DIR, "app.css"), type: "text/css; charset=utf-8" },
  "/games/app.js": { file: join(PUBLIC_DIR, "app.js"), type: "text/javascript; charset=utf-8" },
  "/games/mascot-cat.svg": {
    file: join(DESIGN_ROOT, "assets", "mascots", "mascot-cat.svg"),
    type: "image/svg+xml"
  }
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
