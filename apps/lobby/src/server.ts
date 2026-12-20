import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { health } from "@casino/shared";

const here = fileURLToPath(new URL(".", import.meta.url));
const lobbyRoot = resolve(here, "..");
const publicDir = join(lobbyRoot, "public");
const distDir = join(lobbyRoot, "dist");
const repoRoot = resolve(lobbyRoot, "../..");
const designDir = join(repoRoot, "design");
const wsSdkDir = join(repoRoot, "packages/ws-sdk/dist");
const sharedDistDir = join(repoRoot, "packages/shared/dist");
const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:3000";
const wsOrigin = process.env.WS_ORIGIN ?? "ws://127.0.0.1:3001";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

export function lobbyPort(): number {
  return Number(process.env.LOBBY_PORT ?? 4174);
}

function sendFile(res: ServerResponse, filePath: string) {
  const type = MIME[extname(filePath)] ?? "application/octet-stream";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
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
  const upstream = httpRequest(target, { method: req.method, headers }, (incoming) => {
    res.writeHead(incoming.statusCode ?? 502, incoming.headers);
    incoming.pipe(res);
  });
  upstream.on("error", () => {
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "API_UNAVAILABLE", message: "API Gateway không sẵn sàng" }));
  });
  req.pipe(upstream);
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

export function createLobbyServer() {
  return createServer((req, res) => {
    const url = req.url ?? "/";
    const pathname = url.split("?")[0] ?? "/";

    if (pathname === "/health") {
      sendJson(res, 200, health("lobby"));
      return;
    }

    if (pathname === "/config.json") {
      sendJson(res, 200, {
        wsUrl: `${wsOrigin.replace(/\/$/, "")}/`,
        apiOrigin: ""
      });
      return;
    }

    if (pathname.startsWith("/auth/")) {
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

    if (pathname.startsWith("/vendor/ws-sdk/")) {
      const filePath = safeJoin(wsSdkDir, pathname.slice("/vendor/ws-sdk".length));
      if (filePath && existsSync(filePath) && statSync(filePath).isFile()) {
        sendFile(res, filePath);
        return;
      }
    }

    if (pathname === "/vendor/shared/protocol.js" || pathname === "/vendor/shared/games.js") {
      const filePath = join(sharedDistDir, pathname.slice("/vendor/shared/".length));
      if (existsSync(filePath) && statSync(filePath).isFile()) {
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

    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });
}

export function startLobbyServer(port = lobbyPort(), host = "0.0.0.0") {
  const server = createLobbyServer();
  server.listen(port, host, () => {
    console.log(`lobby listening on ${port}`);
  });
  return server;
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry.endsWith("server.js") || entry.endsWith("server.ts")) {
  startLobbyServer();
}
