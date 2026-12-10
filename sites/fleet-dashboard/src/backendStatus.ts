import { parseTopology, type Topology } from "./topology.ts";
export const backendSources = ["probes", "requests"] as const;
export type BackendSource = typeof backendSources[number];
export const backendServices = ["api", "website"] as const;
export type BackendService = typeof backendServices[number];
export type HttpCounts = { ok: number; failed: number; rejected: number; standby: number; latency_sum_ms: number; latency_max_ms: number };
export type BackendHour = { at: string; probes: Record<BackendService, HttpCounts>; requests: Record<BackendService, HttpCounts> };
export type BackendNode = {
  id: string; name: string; preferred_role: "PRIMARY" | "RESERVE";
  state: "ACTIVE" | "STANDBY" | "UNAVAILABLE" | "UNKNOWN";
  observed_at: string | null; backend_version: string | null;
  ready: boolean | null; replication_lag_bytes: number | null; hours: BackendHour[];
  replica_healthy: boolean | null;
};
export const backendEventKinds = ["FAILOVER", "RECOVERED", "BACKUP_FAILED", "BACKUP_OK", "NODE_UNAVAILABLE", "REPLICATION_LAG", "QUORUM_LOST"] as const;
export type BackendEvent = { at: string; kind: typeof backendEventKinds[number]; node_id: string | null };
export type BackendAvailability = {
  deployment_phase: "rehearsal" | "production" | "unknown";
  schema_version: 1; generated_at: string; auto_failover: boolean | null;
  backup: { state: "OK" | "FAILED" | "UNKNOWN"; last_success_at: string | null };
  nodes: BackendNode[]; events: BackendEvent[];
  role_accounting_since: string | null;
  topology?: Topology | null;
};
export const HOUR_MS = 3600000;
export const emptyHttpCounts = (): HttpCounts => ({ ok: 0, failed: 0, rejected: 0, standby: 0, latency_sum_ms: 0, latency_max_ms: 0 });

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_backend_availability");
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.length || value.length > 160) throw new Error("invalid_backend_availability");
  return value;
}
function timestamp(value: unknown): string {
  const result = text(value);
  if (!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(result) || !Number.isFinite(Date.parse(result))) throw new Error("invalid_backend_availability");
  return result;
}
function optionalTimestamp(value: unknown): string | null { return value === null ? null : timestamp(value); }
function optionalBoolean(value: unknown): boolean | null {
  if (value !== null && typeof value !== "boolean") throw new Error("invalid_backend_availability");
  return value;
}
function nonnegative(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new Error("invalid_backend_availability");
  return value;
}
function choice<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new Error("invalid_backend_availability");
  return value as T;
}
function counts(value: unknown): HttpCounts {
  const row = object(value);
  const result = Object.fromEntries(Object.keys(emptyHttpCounts()).map(key => [key, nonnegative(key === "standby" ? row[key] ?? 0 : row[key])])) as HttpCounts;
  if (![result.ok, result.failed, result.rejected, result.standby].every(Number.isSafeInteger)) throw new Error("invalid_backend_availability");
  if (result.latency_sum_ms < result.latency_max_ms || (!(result.ok + result.failed + result.rejected + result.standby) && result.latency_sum_ms !== 0)) throw new Error("invalid_backend_availability");
  return result;
}
function services(value: unknown): Record<BackendService, HttpCounts> {
  const row = object(value);
  return { api: counts(row.api), website: counts(row.website) };
}

export function parseBackendAvailability(value: unknown): BackendAvailability {
  const root = object(value), backup = object(root.backup);
  if (root.schema_version !== 1 || !Array.isArray(root.nodes) || root.nodes.length !== 2 || !Array.isArray(root.events) || root.events.length > 100) throw new Error("invalid_backend_availability");
  const generated_at = timestamp(root.generated_at), latestHour = Math.floor(Date.parse(generated_at) / HOUR_MS) * HOUR_MS;
  const nodes: BackendNode[] = root.nodes.map(raw => {
    const row = object(raw);
    if (!Array.isArray(row.hours) || row.hours.length > 168) throw new Error("invalid_backend_availability");
    const hours = row.hours.map(rawHour => {
      const hour = object(rawHour), at = timestamp(hour.at), time = Date.parse(at);
      if (time % HOUR_MS || time > latestHour || time < latestHour - 167 * HOUR_MS) throw new Error("invalid_backend_availability");
      return { at, probes: services(hour.probes), requests: services(hour.requests) };
    });
    if (new Set(hours.map(hour => Date.parse(hour.at))).size !== hours.length) throw new Error("invalid_backend_availability");
    const observed_at = optionalTimestamp(row.observed_at);
    if (observed_at && Date.parse(observed_at) > Date.parse(generated_at)) throw new Error("invalid_backend_availability");
    return {
      id: text(row.id), name: text(row.name), preferred_role: choice(row.preferred_role, ["PRIMARY", "RESERVE"]),
      state: choice(row.state, ["ACTIVE", "STANDBY", "UNAVAILABLE", "UNKNOWN"]), observed_at,
      backend_version: row.backend_version === null ? null : text(row.backend_version),
      replica_healthy: optionalBoolean(row.replica_healthy ?? null),
      ready: optionalBoolean(row.ready), replication_lag_bytes: row.replication_lag_bytes === null ? null : nonnegative(row.replication_lag_bytes), hours,
    };
  });
  if (new Set(nodes.map(node => node.id)).size !== 2 || new Set(nodes.map(node => node.preferred_role)).size !== 2) throw new Error("invalid_backend_availability");
  const events = root.events.map(raw => {
    const row = object(raw), at = timestamp(row.at), node_id = row.node_id === null ? null : text(row.node_id);
    if (Date.parse(at) > Date.parse(generated_at) || (node_id !== null && !nodes.some(node => node.id === node_id))) throw new Error("invalid_backend_availability");
    return { at, node_id, kind: choice(row.kind, backendEventKinds) };
  });
  const last_success_at = optionalTimestamp(backup.last_success_at);
  if (last_success_at && Date.parse(last_success_at) > Date.parse(generated_at)) throw new Error("invalid_backend_availability");
  return { topology: parseTopology(root.topology), schema_version: 1, deployment_phase: choice(root.deployment_phase ?? "unknown", ["rehearsal", "production", "unknown"]), generated_at, auto_failover: optionalBoolean(root.auto_failover), nodes, events,
    role_accounting_since: optionalTimestamp(root.role_accounting_since ?? null),
    backup: { state: choice(backup.state, ["OK", "FAILED", "UNKNOWN"]), last_success_at } };
}

export function sumHttpCounts(values: HttpCounts[]): HttpCounts {
  return values.reduce((sum, row) => ({ ok: sum.ok + row.ok, failed: sum.failed + row.failed, rejected: sum.rejected + row.rejected, standby: sum.standby + row.standby,
    latency_sum_ms: sum.latency_sum_ms + row.latency_sum_ms, latency_max_ms: Math.max(sum.latency_max_ms, row.latency_max_ms) }), emptyHttpCounts());
}
export function httpAvailability(value: HttpCounts): number | null {
  return value.ok + value.failed ? 100 * value.ok / (value.ok + value.failed) : null;
}
export function httpHourState(value: HttpCounts): "HEALTHY" | "DEGRADED" | "FAILED" | "UNKNOWN" | "STANDBY" {
  return !value.ok && !value.failed ? value.standby ? "STANDBY" : "UNKNOWN" : !value.failed ? "HEALTHY" : !value.ok ? "FAILED" : "DEGRADED";
}
export function backendDayMarkers(hours: { at: string }[]) {
  const key = (at: string) => new Date(Date.parse(at) + 3 * HOUR_MS).toISOString().slice(0, 10);
  const markers = hours.flatMap((hour, index) => !index || key(hour.at) !== key(hours[index - 1].at) ? [{ at: hour.at, index }] : []);
  return markers.length > 1 && markers[1].index < 12 ? markers.slice(1) : markers;
}
export function backendHistory(node: BackendNode, generatedAt: string, source: BackendSource, service: BackendService, now = Date.parse(generatedAt)) {
  const end = Math.floor(now / HOUR_MS) * HOUR_MS;
  const rows = new Map(node.hours.map(hour => [Date.parse(hour.at), hour]));
  return Array.from({ length: 168 }, (_, index) => {
    const time = end - (167 - index) * HOUR_MS, value = rows.get(time)?.[source][service] ?? emptyHttpCounts();
    return { at: new Date(time).toISOString(), value, state: httpHourState(value), current: time === end };
  });
}
export function observationIsFresh(at: string | null, now = Date.now()): boolean {
  if (!at) return false;
  const age = now - Date.parse(at);
  return Number.isFinite(age) && age >= -10000 && age <= 120000;
}
