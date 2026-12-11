import type { CampaignTimelineData } from "./campaigns";

export function elapsedLabel(milliseconds: number): string {
  const seconds = Math.max(0, milliseconds / 1000);
  if (seconds < 60) return `${Math.round(seconds)} с`;
  if (seconds < 3600) return `${+(seconds / 60).toFixed(1)} мин`;
  if (seconds < 86400) return `${+(seconds / 3600).toFixed(1)} ч`;
  return `${+(seconds / 86400).toFixed(1)} дн`;
}

export function campaignChart(data: CampaignTimelineData, audience?: number | null) {
  const start = Date.parse(data.starts_at);
  const end = Date.parse(data.ends_at ?? data.observed_until);
  const duration = Math.max(1, end - start);
  const maximum = Math.ceil(Math.max(2, audience ?? 0, ...data.points.flatMap(point => [point.delivered, point.acted ?? 0])) / 2) * 2;
  const x = (at: string) => 64 + 712 * Math.max(0, Math.min(1, (Date.parse(at) - start) / duration));
  const y = (value: number) => 230 - 200 * value / maximum;
  const path = (key: "delivered" | "acted") => data.points.filter(point => point[key] != null).map((point, i) => `${i ? "L" : "M"}${x(point.at).toFixed(2)} ${y(point[key]!).toFixed(2)}`).join(" ");
  return { duration, maximum, x, y, delivered: path("delivered"), acknowledged: path("acted") };
}
