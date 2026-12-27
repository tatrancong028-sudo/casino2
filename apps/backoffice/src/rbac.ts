export const ADMIN_ROLES = [
  "SUPER_ADMIN",
  "OPERATOR",
  "CSKH",
  "RISK_ANALYST"
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_PERMISSIONS = [
  "admin.roles.assign",
  "admin.roles.read",
  "admin.audit.read",
  "player.support",
  "player.read",
  "player.lock",
  "player.coins.adjust",
  "game.config.write",
  "game.config.read",
  "risk.read",
  "lotto.results.read",
  "lotto.results.write"
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  SUPER_ADMIN: ADMIN_PERMISSIONS,
  OPERATOR: [
    "admin.roles.read",
    "admin.audit.read",
    "player.read",
    "game.config.write",
    "game.config.read",
    "lotto.results.read",
    "lotto.results.write"
  ],
  CSKH: ["player.support", "player.read", "player.lock", "game.config.read"],
  RISK_ANALYST: ["admin.audit.read", "player.read", "game.config.read", "risk.read", "lotto.results.read"]
};

export type AdminPrincipal = {
  userId: string;
  role: AdminRole;
};

export function isAdminRole(value: string): value is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(value);
}

export function permissionsFor(role: AdminRole): readonly AdminPermission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function assertPermission(
  principal: AdminPrincipal,
  permission: AdminPermission
): void {
  if (!hasPermission(principal.role, permission)) {
    const error = new Error(
      `role ${principal.role} lacks permission ${permission}`
    ) as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
}
