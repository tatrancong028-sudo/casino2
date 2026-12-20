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

export type AuditSink = {
  append(entry: AuditWrite): Promise<AuditRecord>;
  list(): Promise<readonly AuditRecord[]>;
};

export class AuditLog implements AuditSink {
  readonly #rows: AuditRecord[] = [];
  #seq = 0;

  async append(entry: AuditWrite): Promise<AuditRecord> {
    this.#seq += 1;
    const row: AuditRecord = {
      ...entry,
      id: `audit-${this.#seq}`,
      createdAt: new Date().toISOString()
    };
    this.#rows.push(row);
    return row;
  }

  async list(): Promise<readonly AuditRecord[]> {
    return this.#rows;
  }
}

export async function withAudit<T>(
  log: AuditSink,
  meta: Omit<AuditWrite, "beforeValue" | "afterValue">,
  readBefore: () => unknown | Promise<unknown>,
  mutate: () => T | Promise<T>,
  readAfter: (result: T) => unknown,
  undo: (beforeValue: unknown) => void | Promise<void>
): Promise<T> {
  const beforeValue = await readBefore();
  const result = await mutate();
  const afterValue = readAfter(result);
  try {
    await log.append({
      ...meta,
      beforeValue,
      afterValue
    });
  } catch (error) {
    await undo(beforeValue);
    throw error;
  }
  return result;
}

export async function withAuditAsync<T>(
  log: AuditSink,
  meta: Omit<AuditWrite, "beforeValue" | "afterValue">,
  readBefore: () => Promise<unknown>,
  mutate: () => Promise<T>,
  readAfter: (result: T) => Promise<unknown> | unknown,
  undo: (beforeValue: unknown) => Promise<void>
): Promise<T> {
  const beforeValue = await readBefore();
  const result = await mutate();
  const afterValue = await readAfter(result);
  try {
    await log.append({
      ...meta,
      beforeValue,
      afterValue
    });
  } catch (error) {
    await undo(beforeValue);
    throw error;
  }
  return result;
}
