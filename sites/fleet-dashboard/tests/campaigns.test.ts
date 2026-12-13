import test from "node:test";
import assert from "node:assert/strict";
import { campaignPeriod, acknowledgementRate, campaignRequest, newPublication } from "../src/campaigns.ts";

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

test("campaign dates distinguish active, planned, withdrawn and never started", () => {
  const item = { status: "PUBLISHED", starts_at: null, expires_at: null, started_at: "2026-12-11T22:00:00Z", ended_at: null };
  assert.deepEqual(campaignPeriod(item), ["12.12.2026, 01:00:00", "бессрочно"]);
  assert.match(campaignPeriod({...item, expires_at: "2026-12-14T05:00:00Z"})[1], /^план /);
  assert.deepEqual(campaignPeriod({...item, status: "WITHDRAWN", ended_at: "2026-12-13T07:06:43Z"}), ["12.12.2026, 01:00:00", "13.12.2026, 10:06:43"]);
  assert.equal(campaignPeriod({...item, status: "WITHDRAWN", started_at: null})[0], "не запускалась");
  assert.deepEqual(campaignPeriod({...item, status: "DRAFT", started_at: null}), ["—", "—"]);
});
