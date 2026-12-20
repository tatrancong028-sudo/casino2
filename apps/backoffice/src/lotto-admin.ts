import {
  LottoResultBook,
  type LottoProduct,
  type LottoResultRecord,
  type LottoResultStore
} from "@casino/shared";
import { withAudit } from "./audit.js";
import { assertPermission, type AdminPrincipal } from "./rbac.js";
import type { AdminStore } from "./store.js";

export class LottoAdminService {
  readonly results: LottoResultStore;
  readonly #store: AdminStore;

  constructor(store: AdminStore, results: LottoResultStore = new LottoResultBook()) {
    this.#store = store;
    this.results = results;
  }

  async list(
    actor: AdminPrincipal,
    filter?: { product?: LottoProduct; periodKey?: string }
  ): Promise<LottoResultRecord[]> {
    assertPermission(actor, "lotto.results.read");
    return this.results.list(filter);
  }

  async enter(
    actor: AdminPrincipal,
    body: {
      product: string;
      periodKey: string;
      station?: string;
      prizes: unknown;
    }
  ): Promise<LottoResultRecord> {
    assertPermission(actor, "lotto.results.write");
    return withAudit(
      this.#store.audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "lotto.results.enter",
        resourceType: "lotto_result",
        resourceId: `${body.product}:${body.periodKey}:${body.station ?? ""}`
      },
      async () =>
        (await this.results.get({
          product: body.product as LottoProduct,
          periodKey: body.periodKey,
          station: body.station
        })) ?? null,
      () =>
        this.results.enterRegionResult({
          product: body.product,
          periodKey: body.periodKey,
          station: body.station,
          prizes: body.prizes,
          source: "admin_enter",
          actorUserId: actor.userId
        }),
      (result) => result,
      async (beforeValue) => {
        await this.results.restore(
          {
            product: body.product as LottoProduct,
            periodKey: body.periodKey,
            station: body.station
          },
          (beforeValue as LottoResultRecord | null) ?? null
        );
      }
    );
  }

  async sync(
    actor: AdminPrincipal,
    body: {
      product: string;
      periodKey: string;
      station?: string;
      prizes: unknown;
      sourceRef?: string;
    }
  ): Promise<LottoResultRecord> {
    assertPermission(actor, "lotto.results.write");
    return withAudit(
      this.#store.audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "lotto.results.sync",
        resourceType: "lotto_result",
        resourceId: `${body.product}:${body.periodKey}:${body.station ?? ""}`
      },
      async () =>
        (await this.results.get({
          product: body.product as LottoProduct,
          periodKey: body.periodKey,
          station: body.station
        })) ?? null,
      () =>
        this.results.enterRegionResult({
          product: body.product,
          periodKey: body.periodKey,
          station: body.station,
          prizes: body.prizes,
          source: "admin_sync",
          sourceRef: body.sourceRef,
          actorUserId: actor.userId
        }),
      (result) => result,
      async (beforeValue) => {
        await this.results.restore(
          {
            product: body.product as LottoProduct,
            periodKey: body.periodKey,
            station: body.station
          },
          (beforeValue as LottoResultRecord | null) ?? null
        );
      }
    );
  }

  async approve(
    actor: AdminPrincipal,
    body: { product: string; periodKey: string; station?: string }
  ): Promise<LottoResultRecord> {
    assertPermission(actor, "lotto.results.write");
    return withAudit(
      this.#store.audit,
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "lotto.results.approve",
        resourceType: "lotto_result",
        resourceId: `${body.product}:${body.periodKey}:${body.station ?? ""}`
      },
      async () =>
        (await this.results.get({
          product: body.product as LottoProduct,
          periodKey: body.periodKey,
          station: body.station
        })) ?? null,
      () =>
        this.results.approveRegionResult({
          product: body.product,
          periodKey: body.periodKey,
          station: body.station,
          actorUserId: actor.userId
        }),
      (result) => result,
      async (beforeValue) => {
        await this.results.restore(
          {
            product: body.product as LottoProduct,
            periodKey: body.periodKey,
            station: body.station
          },
          (beforeValue as LottoResultRecord | null) ?? null
        );
      }
    );
  }
}
