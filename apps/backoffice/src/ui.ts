import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerResponse } from "node:http";

const BACKOFFICE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = join(BACKOFFICE_ROOT, "public");
const DESIGN_DIR = join(BACKOFFICE_ROOT, "..", "..", "design");

const STATIC_FILES: Record<string, { path: string; type: string }> = {
  "/": { path: join(PUBLIC_DIR, "index.html"), type: "text/html; charset=utf-8" },
  "/index.html": { path: join(PUBLIC_DIR, "index.html"), type: "text/html; charset=utf-8" },
  "/app.css": { path: join(PUBLIC_DIR, "app.css"), type: "text/css; charset=utf-8" },
  "/app.js": { path: join(PUBLIC_DIR, "app.js"), type: "text/javascript; charset=utf-8" },
  "/tokens.css": { path: join(DESIGN_DIR, "tokens.css"), type: "text/css; charset=utf-8" },
  "/mascot-cat.svg": {
    path: join(DESIGN_DIR, "assets", "mascots", "mascot-cat.svg"),
    type: "image/svg+xml"
  }
};

function isInside(root: string, candidate: string): boolean {
  const resolvedRoot = normalize(root);
  const resolved = normalize(candidate);
  return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}/`);
}

/** Serves the internal Backoffice UI. Admin JSON routes stay under /admin. */
export async function tryServeBackofficeUi(
  pathname: string,
  res: ServerResponse
): Promise<boolean> {
  const file = STATIC_FILES[pathname];
  if (!file) return false;
  if (!isInside(PUBLIC_DIR, file.path) && !isInside(DESIGN_DIR, file.path)) {
    return false;
  }
  try {
    const body = await readFile(file.path);
    res.writeHead(200, {
      "content-type": file.type,
      "cache-control": "no-store"
    });
    res.end(body);
    return true;
  } catch {
    res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "not found" }));
    return true;
  }
}
