import { hasRefreshableSession } from "./session.js";
import type { KeyValueStore } from "./types.js";

export const PUBLIC_PATHS = new Set(["/", "/login", "/register", "/forgot", "/reset", "/otp"]);
export const PRIVATE_PATHS = new Set(["/sanh"]);

export function normalizePath(pathname: string): string {
  if (!pathname || pathname === "/") return "/login";
  return pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
}

export function loginRedirect(pathname: string, search = ""): string {
  const next = `${pathname}${search}`;
  const params = new URLSearchParams();
  if (next && next !== "/login") params.set("next", next);
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

export function resolveRoute(
  pathname: string,
  search: string,
  store: KeyValueStore
): { path: string; redirect?: string } {
  const path = normalizePath(pathname);
  const authed = hasRefreshableSession(store);
  if (PRIVATE_PATHS.has(path) && !authed) {
    return { path, redirect: loginRedirect(path, search) };
  }
  if ((path === "/login" || path === "/register") && authed) {
    const next = new URLSearchParams(search).get("next");
    return { path, redirect: next && next.startsWith("/") ? next : "/sanh" };
  }
  if (path === "/otp" && !authed) {
    return { path };
  }
  return { path };
}

export function screenForPath(path: string): string {
  if (path === "/register") return "register";
  if (path === "/forgot") return "forgot";
  if (path === "/reset") return "reset";
  if (path === "/otp") return "otp";
  if (path === "/sanh") return "lobby";
  return "login";
}
