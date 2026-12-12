export const streams = ["service", "timeweb", "netcup", "protection"] as const;
export type Stream = typeof streams[number];
export const stateNames = { UP: "Работает", ACTIVE: "Активен", STANDBY: "Готовый резерв", DOWN: "Недоступен", DEGRADED: "Проблема резерва", UNKNOWN: "Нет наблюдений" };
export type State = keyof typeof stateNames;
export type Interval = [number, number, State];
export type History = { schema: 1; since: number; generated_at: number; cadence_seconds: number; max_hold_seconds: number; intervals: Record<Stream, Interval[]>; hours: { at: number; checks: number; failed: number; http5xx: number; http4xx: number; transport: number; p50: number | null; p95: number | null; lag: Record<"timeweb" | "netcup", number | null> }[]; events: { at: number; kind: "ROLE_CHANGE" | "VERSION_CHANGE"; source: string; target: string }[]; days: { at: number; stream: Stream; state: State; seconds: number }[] };
function numeric(v: unknown): v is number { return typeof v === "number" && Number.isFinite(v) && v >= 0; }
export function readHistory(raw: unknown): History {
  const h = raw as History;
  if (!h || h.schema !== 1 || !numeric(h.since) || !numeric(h.generated_at) || h.since > h.generated_at || h.cadence_seconds !== 15 || h.max_hold_seconds !== 30 || !h.intervals || !Array.isArray(h.hours) || h.hours.length > 2162 || !Array.isArray(h.events) || !Array.isArray(h.days)) throw Error("invalid_history");
  for (const stream of streams) {
    const rows = h.intervals[stream];
    if (!Array.isArray(rows) || rows.length > 600000) throw Error("invalid_intervals");
    let last = 0;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3 || !numeric(row[0]) || !numeric(row[1]) || row[0] < last || row[1] < row[0] || row[1] > h.generated_at || !Object.hasOwn(stateNames,row[2])) throw Error("invalid_interval");
      last = row[1];
    }
  }
  let previousHour = -1;
  for (const p of h.hours) {
    if (!numeric(p.at) || p.at <= previousHour || p.at % 3600 || p.at > h.generated_at || ![p.checks, p.failed, p.http5xx, p.http4xx, p.transport].every(v => numeric(v) && Number.isInteger(v)) || p.failed > p.checks || p.http5xx + p.http4xx + p.transport > p.failed || ![p.p50, p.p95, p.lag?.timeweb, p.lag?.netcup].every(v => v === null || numeric(v)) || (p.p50 !== null && p.p95 !== null && p.p50 > p.p95)) throw Error("invalid_diagnostics");
    previousHour = p.at;
  }
  for (const e of h.events) if (!numeric(e.at) || e.at > h.generated_at || !["ROLE_CHANGE", "VERSION_CHANGE"].includes(e.kind) || !["timeweb", "netcup"].includes(e.source) || typeof e.target !== "string" || e.target.length > 160 || (e.kind === "ROLE_CHANGE" && !["timeweb", "netcup"].includes(e.target))) throw Error("invalid_event");
  for (const d of h.days) if (!numeric(d.at) || !numeric(d.seconds) || d.seconds > 86400.01 || !streams.includes(d.stream) || !Object.hasOwn(stateNames,d.state)) throw Error("invalid_day");
  return h;
}
export function clip(rows: Interval[], start: number, end: number): Interval[] {
  const result: Interval[] = []; let cursor = start;
  for (const [a,b,state] of rows) {
    const left = Math.max(start,a), right = Math.min(end,b);
    if (right <= left) continue;
    if (left > cursor) result.push([cursor,left,"UNKNOWN"]);
    const previous = result.at(-1);
    if (previous && previous[2] === state && previous[1] === left) previous[1] = right;
    else result.push([left,right,state]);
    cursor = right;
  }
  if (cursor < end) result.push([cursor,end,"UNKNOWN"]);
  return result;
}
export function summary(rows: Interval[], start: number, end: number) {
  const totals = Object.fromEntries(Object.keys(stateNames).map(s => [s,0])) as Record<State,number>;
  const intervals = clip(rows,start,end);
  for (const [a,b,s] of intervals) totals[s] += b-a;
  const observed = Math.max(0,end-start-totals.UNKNOWN);
  const healthy = totals.UP + totals.ACTIVE + totals.STANDBY;
  const outages = intervals.filter(r => r[2] === "DOWN");
  return { totals, percent: observed ? healthy/observed*100 : null, coverage: end>start ? observed/(end-start)*100 : 0, incidents: outages.length, longest: Math.max(0,...outages.map(r=>r[1]-r[0])) };
}
export function duration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} с`;
  if (seconds < 3600) return `${Math.floor(seconds/60)} м ${Math.round(seconds%60)} с`;
  if (seconds < 86400) return `${Math.floor(seconds/3600)} ч ${Math.floor(seconds%3600/60)} м`;
  return `${Math.floor(seconds/86400)} д ${Math.floor(seconds%86400/3600)} ч`;
}
export const stamp = (seconds: number) => new Date(seconds*1000).toLocaleString("ru-RU", { timeZone:"Europe/Moscow", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit" });
export const percent = (v: number | null) => v === null ? "—" : `${v.toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:3})}%`;
