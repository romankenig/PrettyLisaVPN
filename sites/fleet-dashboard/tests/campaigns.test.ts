import test from "node:test";
import assert from "node:assert/strict";
import { acknowledgementRate, campaignRequest, newPublication } from "../src/campaigns.ts";

test("zero deliveries and repeat modes have no invented acknowledgement percentage", () => {
  assert.equal(acknowledgementRate(0, 0), "—");
  assert.equal(acknowledgementRate(10, null), "—");
  assert.equal(acknowledgementRate(4, 1), "25.0%");
  assert.equal(newPublication("id").user_ids, null);
});

test("write transport sends anti-CSRF header and surfaces conflict without pretending success", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(input, "/dashboard/api/message-campaigns/id/publish");
    assert.equal((init?.headers as Record<string, string>)["X-PrettyLisaVPN-Action"], "campaigns");
    assert.equal(init?.credentials, "same-origin");
    return new Response(JSON.stringify({ error: { code: "CAMPAIGN_CHANGED" } }), { status: 409 });
  };
  try { await assert.rejects(campaignRequest("/id/publish", "POST", { version: 1 }), /изменён/); }
  finally { globalThis.fetch = original; }
});
