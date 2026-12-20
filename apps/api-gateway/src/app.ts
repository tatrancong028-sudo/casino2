import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPool, createRedis, type DbPool, type RedisClient } from "@casino/shared";
import {
  assertActiveSession,
  AuthError,
  confirmTwoFactorChange,
  getDevicesForSession,
  getHealth as accountHealth,
  isTwoFactorChallenge,
  listOAuthProviders,
  login,
  oauthLogin,
  refresh,
  register,
  revoke,
  sendOtp,
  startTwoFactorChange,
  trustDeviceForSession,
  verifyAccessToken,
  verifyLoginOtp
} from "@casino/account";
import { getHealth as ledgerHealth, LedgerError } from "@casino/ledger";
import { getHealth } from "./index.js";
import { applyCors, bearerToken, clientIp, readJson, send } from "./http.js";
import { enforceRateLimit } from "./rate-limit.js";

function fingerprintOf(req: IncomingMessage, body?: Record<string, unknown>): string | undefined {
  const header = req.headers["x-device-fingerprint"];
  if (typeof header === "string" && header.trim()) return header.trim();
  if (body?.fingerprint) return String(body.fingerprint);
  return undefined;
}

function isAuthRoute(url: string): boolean {
  return url.startsWith("/auth/");
}

async function optionalUserId(pool: DbPool, req: IncomingMessage): Promise<string | undefined> {
  const access = bearerToken(req);
  if (!access) return undefined;
  try {
    const claims = await verifyAccessToken(access);
    await assertActiveSession(pool, claims.sid, claims.sub);
    return claims.sub;
  } catch {
    return undefined;
  }
}

export function createApiServer(pool: DbPool = createPool(), redisClient?: RedisClient) {
  let redisPromise: Promise<RedisClient> | null = redisClient ? Promise.resolve(redisClient) : null;
  const ownsRedis = !redisClient;

  async function redis(): Promise<RedisClient> {
    redisPromise ??= createRedis();
    return redisPromise;
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = req.url ?? "/";
      applyCors(req, res);

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "GET" && url === "/health") {
        send(res, 200, {
          ...getHealth(),
          account: accountHealth(),
          ledger: ledgerHealth()
        });
        return;
      }

      const bodyNeeded =
        req.method === "POST" &&
        [
          "/auth/register",
          "/auth/login",
          "/auth/refresh",
          "/auth/logout",
          "/auth/oauth",
          "/auth/otp/send",
          "/auth/otp/verify",
          "/auth/2fa/enable",
          "/auth/2fa/enable/confirm",
          "/auth/2fa/disable",
          "/auth/2fa/disable/confirm"
        ].includes(url);
      const body = bodyNeeded ? await readJson(req) : {};
      const fingerprint = fingerprintOf(req, body);

      const limited = await enforceRateLimit(await redis(), {
        ip: clientIp(req),
        userId: await optionalUserId(pool, req),
        fingerprint,
        authRoute: isAuthRoute(url)
      });
      if (!limited.allowed) {
        send(res, 429, {
          error: "RATE_LIMITED",
          message: "Too many requests",
          scope: limited.scope
        });
        return;
      }

      if (req.method === "GET" && url === "/auth/oauth/providers") {
        send(res, 200, { providers: listOAuthProviders() });
        return;
      }

      if (req.method === "POST" && url === "/auth/register") {
        const result = await register(pool, {
          username: body.username ? String(body.username) : undefined,
          email: body.email ? String(body.email) : undefined,
          phone: body.phone ? String(body.phone) : undefined,
          password: String(body.password ?? ""),
          fingerprint,
          ip: clientIp(req),
          userAgent: req.headers["user-agent"]
        });
        send(res, 201, result);
        return;
      }

      if (req.method === "POST" && url === "/auth/login") {
        const result = await login(pool, {
          identifier: String(body.identifier ?? body.username ?? ""),
          password: String(body.password ?? ""),
          fingerprint,
          ip: clientIp(req),
          userAgent: req.headers["user-agent"]
        });
        send(res, 200, result);
        return;
      }

      if (req.method === "POST" && url === "/auth/oauth") {
        const result = await oauthLogin(pool, {
          provider: String(body.provider ?? ""),
          token: String(body.token ?? ""),
          fingerprint,
          ip: clientIp(req),
          userAgent: req.headers["user-agent"]
        });
        send(res, isTwoFactorChallenge(result) ? 200 : 200, result);
        return;
      }

      if (req.method === "POST" && url === "/auth/otp/send") {
        send(res, 200, await sendOtp(String(body.challengeId ?? "")));
        return;
      }

      if (req.method === "POST" && url === "/auth/otp/verify") {
        send(
          res,
          200,
          await verifyLoginOtp(pool, {
            challengeId: String(body.challengeId ?? ""),
            code: String(body.code ?? body.otp ?? ""),
            fingerprint,
            ip: clientIp(req),
            userAgent: req.headers["user-agent"]
          })
        );
        return;
      }

      if (req.method === "POST" && url === "/auth/2fa/enable") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(res, 200, await startTwoFactorChange(pool, { accessToken: access, fingerprint, enable: true }));
        return;
      }

      if (req.method === "POST" && url === "/auth/2fa/enable/confirm") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(
          res,
          200,
          await confirmTwoFactorChange(pool, {
            accessToken: access,
            fingerprint,
            challengeId: String(body.challengeId ?? ""),
            code: String(body.code ?? body.otp ?? ""),
            enable: true
          })
        );
        return;
      }

      if (req.method === "POST" && url === "/auth/2fa/disable") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(res, 200, await startTwoFactorChange(pool, { accessToken: access, fingerprint, enable: false }));
        return;
      }

      if (req.method === "POST" && url === "/auth/2fa/disable/confirm") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(
          res,
          200,
          await confirmTwoFactorChange(pool, {
            accessToken: access,
            fingerprint,
            challengeId: String(body.challengeId ?? ""),
            code: String(body.code ?? body.otp ?? ""),
            enable: false
          })
        );
        return;
      }

      if (req.method === "GET" && url === "/auth/devices") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(res, 200, { devices: await getDevicesForSession(pool, access) });
        return;
      }

      if (req.method === "POST" && url === "/auth/devices/trust") {
        const access = bearerToken(req);
        if (!access) throw new AuthError("UNAUTHORIZED", "Access token is required", 401);
        send(res, 200, await trustDeviceForSession(pool, access, fingerprint));
        return;
      }

      if (req.method === "POST" && url === "/auth/refresh") {
        send(res, 200, await refresh(pool, String(body.refreshToken ?? "")));
        return;
      }

      if (req.method === "POST" && url === "/auth/logout") {
        const access = bearerToken(req);
        let sessionId: string | undefined;
        if (access) {
          try {
            const claims = await verifyAccessToken(access);
            await assertActiveSession(pool, claims.sid, claims.sub);
            sessionId = claims.sid;
          } catch {
            sessionId = undefined;
          }
        }
        send(
          res,
          200,
          await revoke(pool, {
            refreshToken: body.refreshToken ? String(body.refreshToken) : undefined,
            sessionId
          })
        );
        return;
      }

      send(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof AuthError || error instanceof LedgerError) {
        send(res, error.status, { error: error.code, message: error.message });
        return;
      }
      send(res, 500, {
        error: "INTERNAL",
        message: error instanceof Error ? error.message : "error"
      });
    }
  });

  server.on("close", () => {
    if (!ownsRedis || !redisPromise) return;
    void redisPromise.then((client) => {
      if (client.isOpen) return client.quit();
      return undefined;
    });
  });

  return server;
}
