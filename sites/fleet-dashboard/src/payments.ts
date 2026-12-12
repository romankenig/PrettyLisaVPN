import type { Series } from "./analytics";

export type Currency = "RUB" | "USD";
export type PaymentPoint = { date: string; first_count: number; repeat_count: number; amount_minor: Record<Currency, { first: number; repeat: number }> };
export type PaymentHistory = { schema: 1; plan: string; timezone: "GMT+3"; updated_at: string; from_date: string; through_date: string; partial_date: string; points: PaymentPoint[] };

export function readPaymentHistory(value: unknown): PaymentHistory {
  const data = value as PaymentHistory;
  const validDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
  if (!data || data.schema !== 1 || data.timezone !== "GMT+3" || typeof data.plan !== "string" || !Number.isFinite(Date.parse(data.updated_at)) || !validDate(data.from_date) || !validDate(data.through_date) || data.partial_date !== data.through_date || new Date(Date.parse(data.updated_at) + 3 * 3600_000).toISOString().slice(0, 10) !== data.partial_date || !Array.isArray(data.points) || !data.points.length || data.points.length > 63) throw new Error("Invalid payment history");
  data.points.forEach((point, i) => {
    const expected = new Date(Date.parse(data.from_date) + i * 86400_000).toISOString().slice(0, 10);
    if (!point || point.date !== expected || !integer(point.first_count) || !integer(point.repeat_count) || !point.amount_minor) throw new Error("Invalid payment point");
    for (const currency of ["RUB", "USD"] as const) for (const kind of ["first", "repeat"] as const) {
      if (!integer(point.amount_minor[currency]?.[kind])) throw new Error("Invalid payment amount");
    }
    for (const kind of ["first", "repeat"] as const) {
      const total = point.amount_minor.RUB[kind] + point.amount_minor.USD[kind];
      if ((point[`${kind}_count`] === 0) !== (total === 0)) throw new Error("Inconsistent payment count");
    }
  });
  if (data.points.at(-1)?.date !== data.through_date) throw new Error("Invalid payment period");
  return data;
}

export function paymentSeries(data: PaymentHistory, currency?: Currency): Series[] {
  return (["first", "repeat"] as const).map(kind => ({
    name: kind === "first" ? "Первая оплата" : "Повторные оплаты",
    color: kind === "first" ? "#5f22d9" : "#17655c", dashed: kind === "repeat",
    values: data.points.map(point => currency ? point.amount_minor[currency][kind] / 100 : point[`${kind}_count`]),
  }));
}
