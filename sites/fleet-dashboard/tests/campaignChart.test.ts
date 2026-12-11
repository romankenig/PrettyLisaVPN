import test from "node:test";
import assert from "node:assert/strict";
import { campaignChart, elapsedLabel } from "../src/campaignChart.ts";
import type { CampaignTimelineData } from "../src/campaigns.ts";

const data: CampaignTimelineData = {
  starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-03T00:00:00Z",
  observed_until: "2026-12-02T00:00:00Z", generated_at: "2026-12-02T00:00:00Z",
  points: [{ at: "2026-12-01T00:00:00Z", delivered: 0, acknowledged: 0, acted: 0 }, { at: "2026-12-02T00:00:00Z", delivered: 10, acknowledged: 9, acted: 4 }],
};
test("active campaign axis reaches expiry while lines stop at observation", () => {
  const chart = campaignChart(data);
  assert.equal(chart.x(data.observed_until), 420);
  assert.equal(chart.x(data.ends_at!), 776);
  assert.equal(chart.delivered, "M64.00 230.00 L420.00 30.00");
  assert.equal(chart.acknowledged, "M64.00 230.00 L420.00 150.00");
});
test("old backend closure ACKs are never substituted for target actions", () => {
  const chart = campaignChart({ ...data, ends_at: null, points: data.points.map(p => ({ ...p, acted: undefined })) });
  assert.equal(chart.x(data.observed_until), 776);
  assert.equal(chart.acknowledged, "");
});
test("repeat campaigns also show target actions independently of ACK", () => {
  assert.equal(campaignChart({ ...data, points: data.points.map(p => ({ ...p, acknowledged: null })) }).acknowledged, campaignChart(data).acknowledged);
});
test("zero and scheduled data remain finite, time labels cover short and long periods", () => {
  const chart = campaignChart({ ...data, points: [] });
  assert.equal(chart.delivered, "");
  assert.ok(Number.isFinite(chart.maximum));
  assert.equal(elapsedLabel(0), "0 с");
  assert.equal(elapsedLabel(60000), "1 мин");
  assert.equal(elapsedLabel(3600000), "1 ч");
  assert.equal(elapsedLabel(86400000), "1 дн");
});

test("launch audience sets the scale without clipping actual deliveries", () => {
  assert.equal(campaignChart(data, 100).maximum, 100);
  assert.equal(campaignChart(data, 100).y(100), 30);
  assert.equal(campaignChart(data, 0).maximum, 10);
  assert.equal(campaignChart(data, null).maximum, 10);
  assert.equal(campaignChart(data, 3).maximum, 10);
});
