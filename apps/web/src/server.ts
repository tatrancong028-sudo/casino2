import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const webRoot = resolve(here, "..");
const publicDir = join(webRoot, "public");
const distDir = join(webRoot, "dist");
const repoRoot = resolve(webRoot, "../..");
const designDir = join(repoRoot, "design");
const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:3000";
const port = Number(process.env.WEB_PORT ?? 4173);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".map": "application/json"
};

function sendFile(res: ServerResponse, filePath: string) {
  const type = MIME[extname(filePath)] ?? "application/octet-stream";
  res.writeHead(200, { "content-type": type });
  createReadStream(filePath).pipe(res);
}

function safeJoin(root: string, requestPath: string): string | null {
  const decoded = decodeURIComponent(requestPath.split("?")[0] ?? "/");
  const resolved = resolve(root, `.${normalize(decoded)}`);
  if (!resolved.startsWith(root)) return null;
  return resolved;
}

function proxy(req: IncomingMessage, res: ServerResponse) {
  const target = new URL(req.url ?? "/", apiOrigin);
  const headers = { ...req.headers, host: target.host };
  const upstream = httpRequest(
    target,
    { method: req.method, headers },
    (incoming) => {
      res.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(res);
    }
  );
  upstream.on("error", () => {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "API_UNAVAILABLE", message: "API Gateway không sẵn sàng" }));
  });
  req.pipe(upstream);
}

function spaFallback(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot" ||
    pathname === "/reset" ||
    pathname === "/otp" ||
    pathname === "/sanh"
  );
}

const server = createServer((req, res) => {
  const url = req.url ?? "/";
  const pathname = url.split("?")[0] ?? "/";

  if (pathname.startsWith("/auth/") || pathname === "/health") {
    proxy(req, res);
    return;
  }

  if (pathname.startsWith("/design/")) {
    const filePath = safeJoin(designDir, pathname.slice("/design".length));
    if (filePath && existsSync(filePath) && statSync(filePath).isFile()) {
      sendFile(res, filePath);
      return;
    }
  }

  if (pathname.startsWith("/dist/")) {
    const filePath = safeJoin(distDir, pathname.slice("/dist".length));
    if (filePath && existsSync(filePath) && statSync(filePath).isFile()) {
      sendFile(res, filePath);
      return;
    }
  }

  const publicPath = pathname === "/" ? "/index.html" : pathname;
  const publicFile = safeJoin(publicDir, publicPath);
  if (publicFile && existsSync(publicFile) && statSync(publicFile).isFile()) {
    sendFile(res, publicFile);
    return;
  }

  if (spaFallback(pathname)) {
    sendFile(res, join(publicDir, "index.html"));
    return;
  }

  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

server.listen(port, () => {
  console.log(`web listening on ${port}, proxy ${apiOrigin}`);
});
