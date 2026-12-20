import type { AdminRole } from "./rbac.js";

export type AuditRecord = {
  id: string;
  actorUserId: string;
  actorRole: AdminRole;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeValue: unknown;
  afterValue: unknown;
  createdAt: string;
};

export type AuditWrite = Omit<AuditRecord, "id" | "createdAt">;

export class AuditLog {
  readonly #rows: AuditRecord[] = [];
  #seq = 0;

  append(entry: AuditWrite): AuditRecord {
    this.#seq += 1;
    const row: AuditRecord = {
      ...entry,
      id: `audit-${this.#seq}`,
      createdAt: new Date().toISOString()
    };
    this.#rows.push(row);
    return row;
  }

  list(): readonly AuditRecord[] {
    return this.#rows;
  }
}

export function withAudit<T>(
  log: AuditLog,
  meta: Omit<AuditWrite, "beforeValue" | "afterValue">,
  readBefore: () => unknown,
  mutate: () => T,
  readAfter: (result: T) => unknown
): T {
  const beforeValue = readBefore();
  const result = mutate();
  const afterValue = readAfter(result);
  log.append({
    ...meta,
    beforeValue,
    afterValue
  });
  return result;
}
