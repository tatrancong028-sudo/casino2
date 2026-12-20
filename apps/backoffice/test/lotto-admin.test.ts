import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { generatePrizeBoard } from "@casino/shared";
import { createAdminServer } from "../src/admin-api.ts";
import { LottoAdminService } from "../src/lotto-admin.ts";
import { AdminStore } from "../src/store.ts";

const TOKEN = "internal-admin-token";

async function listen(server: ReturnType<typeof createServer>): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected TCP address");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
}

function headers(userId: string): Record<string, string> {
  return {
    authorization: `Bearer ${TOKEN}`,
    "content-type": "application/json",
    "x-admin-user-id": userId
  };
}

test("CSKH and Risk Analyst cannot enter or approve KQXS; operator can", async () => {
  const store = new AdminStore();
  store.seedRole("cskh", "CSKH");
  store.seedRole("risk", "RISK_ANALYST");
  store.seedRole("ops", "OPERATOR");
  store.seedRole("root", "SUPER_ADMIN");
  const lotto = new LottoAdminService(store);
  const server = createAdminServer(store, TOKEN, lotto);
  const { url, close } = await listen(server);
  const prizes = generatePrizeBoard("NORTH_27");
  const payload = {
    product: "NORTH",
    periodKey: "2026-12-20",
    prizes
  };

  try {
    const cskhEnter = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers("cskh"),
      body: JSON.stringify(payload)
    });
    assert.equal(cskhEnter.status, 403);

    const riskEnter = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers("risk"),
      body: JSON.stringify(payload)
    });
    assert.equal(riskEnter.status, 403);

    const entered = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers("ops"),
      body: JSON.stringify(payload)
    });
    assert.equal(entered.status, 200);
    const pending = (await entered.json()) as { approvalStatus: string; prizes: { structure: string } };
    assert.equal(pending.approvalStatus, "pending");
    assert.equal(pending.prizes.structure, "NORTH_27");

    const riskApprove = await fetch(`${url}/admin/lotto/results/approve`, {
      method: "POST",
      headers: headers("risk"),
      body: JSON.stringify({ product: "NORTH", periodKey: "2026-12-20" })
    });
    assert.equal(riskApprove.status, 403);

    const approved = await fetch(`${url}/admin/lotto/results/approve`, {
      method: "POST",
      headers: headers("root"),
      body: JSON.stringify({ product: "NORTH", periodKey: "2026-12-20" })
    });
    assert.equal(approved.status, 200);
    const body = (await approved.json()) as { approvalStatus: string; approvedBy: string };
    assert.equal(body.approvalStatus, "approved");
    assert.equal(body.approvedBy, "root");

    const listed = await fetch(`${url}/admin/lotto/results?product=NORTH&periodKey=2026-12-20`, {
      headers: headers("risk")
    });
    assert.equal(listed.status, 200);
    const listBody = (await listed.json()) as { results: Array<{ approvalStatus: string }> };
    assert.equal(listBody.results[0]?.approvalStatus, "approved");

    const audit = await store.audit.list();
    assert.equal(audit.some((row) => row.action === "lotto.results.enter"), true);
    assert.equal(audit.some((row) => row.action === "lotto.results.approve"), true);
  } finally {
    await close();
  }
});

test("admin sync stores a pending 18-prize SOUTH board and rejects incomplete prizes", async () => {
  const store = new AdminStore();
  store.seedRole("ops", "OPERATOR");
  const lotto = new LottoAdminService(store);
  const server = createAdminServer(store, TOKEN, lotto);
  const { url, close } = await listen(server);
  try {
    const incomplete = await fetch(`${url}/admin/lotto/results/sync`, {
      method: "POST",
      headers: headers("ops"),
      body: JSON.stringify({
        product: "SOUTH",
        periodKey: "2026-12-20",
        station: "HCM",
        sourceRef: "manual-sync",
        prizes: { structure: "SOUTH_18", special: "123456" }
      })
    });
    assert.equal(incomplete.status, 400);

    const prizes = generatePrizeBoard("SOUTH_18");
    const synced = await fetch(`${url}/admin/lotto/results/sync`, {
      method: "POST",
      headers: headers("ops"),
      body: JSON.stringify({
        product: "SOUTH",
        periodKey: "2026-12-20",
        station: "HCM",
        sourceRef: "manual-sync",
        prizes
      })
    });
    assert.equal(synced.status, 200);
    const body = (await synced.json()) as {
      approvalStatus: string;
      source: string;
      prizes: { structure: string };
    };
    assert.equal(body.approvalStatus, "pending");
    assert.equal(body.source, "admin_sync");
    assert.equal(body.prizes.structure, "SOUTH_18");

    const fast = await fetch(`${url}/admin/lotto/results/enter`, {
      method: "POST",
      headers: headers("ops"),
      body: JSON.stringify({
        product: "FAST_1M",
        periodKey: "fast-1",
        prizes: generatePrizeBoard("NORTH_27")
      })
    });
    assert.equal(fast.status, 409);
  } finally {
    await close();
  }
});
