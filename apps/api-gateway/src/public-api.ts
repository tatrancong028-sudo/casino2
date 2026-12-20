import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { health } from "@casino/shared";

/** Player-facing routes only. Admin paths must never appear here. */
export const PUBLIC_ROUTES = ["GET /health"] as const;

export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export function assertPublicRouteTable(routes: readonly string[] = PUBLIC_ROUTES): void {
  for (const route of routes) {
    const path = route.split(" ")[1] ?? route;
    if (isAdminPath(path) || path.includes("admin")) {
      throw new Error(`public player API must not mount admin route ${route}`);
    }
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function handlePublicRequest(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", "http://player.public");
  if (isAdminPath(url.pathname)) {
    send(res, 404, { error: "not found" });
    return;
  }
  if ((req.method ?? "GET") === "GET" && url.pathname === "/health") {
    send(res, 200, health("api-gateway"));
    return;
  }
  send(res, 404, { error: "not found" });
}

export function createPublicServer(): Server {
  assertPublicRouteTable();
  return createServer(handlePublicRequest);
}
