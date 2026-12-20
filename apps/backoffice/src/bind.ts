const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Admin HTTP must bind a loopback or RFC1918 address, never a public wildcard. */
export function assertInternalBindHost(host: string): void {
  const normalized = host.trim().toLowerCase();
  if (!normalized || normalized === "0.0.0.0" || normalized === "::" || normalized === "*") {
    throw new Error(
      "admin API must bind an internal interface (loopback or private), not a public wildcard"
    );
  }
  if (LOOPBACK.has(normalized) || isPrivateIpv4(normalized)) {
    return;
  }
  throw new Error(
    `admin API bind host ${host} is not an internal interface`
  );
}

export function adminBindFromEnv(env: NodeJS.ProcessEnv = process.env): {
  host: string;
  port: number;
} {
  const host = env.ADMIN_BIND_HOST ?? "127.0.0.1";
  const port = Number(env.ADMIN_BIND_PORT ?? "7080");
  assertInternalBindHost(host);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("ADMIN_BIND_PORT must be a valid TCP port");
  }
  return { host, port };
}
