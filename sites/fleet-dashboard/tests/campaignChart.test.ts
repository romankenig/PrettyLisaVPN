import test from "node:test";
import assert from "node:assert/strict";
import { campaignChart, elapsedLabel } from "../src/campaignChart.ts";
import type { CampaignTimelineData } from "../src/campaigns.ts";

const data: CampaignTimelineData = {
  starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-03T00:00:00Z",
  observed_until: "2026-12-02T00:00:00Z", generated_at: "2026-12-02T00:00:00Z",
  points: [{ at: "2026-12-01T00:00:00Z", delivered: 0, acknowledged: 0 }, { at: "2026-12-02T00:00:00Z", delivered: 10, acknowledged: 4 }],
};
test("active campaign axis reaches expiry while lines stop at observation", () => {
  const chart = campaignChart(data);
  assert.equal(chart.x(data.observed_until), 420);
  assert.equal(chart.x(data.ends_at!), 776);
  assert.equal(chart.delivered, "M64.00 230.00 H420.00 V30.00");
  assert.equal(chart.acknowledged, "M64.00 230.00 H420.00 V150.00");
});
test("open-ended campaign ends now, repeat mode has no fake zero ACK line", () => {
  const chart = campaignChart({ ...data, ends_at: null, points: data.points.map(p => ({ ...p, acknowledged: null })) });
  assert.equal(chart.x(data.observed_until), 776);
  assert.equal(chart.acknowledged, "");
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
