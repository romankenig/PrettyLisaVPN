export type Observation = { key: string; value: string; source: string; observed_at: string; ttl_seconds: number; state: string };
export type InfrastructureNode = { id: string; logical_name: string; lifecycle: string; public_ip: string | null; seller: string | null; region: string | null; cost: string | null; seller_source: string | null; seller_checked_at: string | null; cost_source: string | null; cost_checked_at: string | null; network_operator: string | null; asn: string | null; dns: string[]; services: string[]; observations: Observation[] };
export type Topology = { nodes: InfrastructureNode[]; links: { from: string; to: string; kind: string; lifecycle: string; evidence: string }[] };
const lifecycles = ["active", "prepared", "compatibility", "retired"];
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_topology");
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.length || value.length > 300) throw new Error("invalid_topology");
  return value;
}
function choice(value: unknown, values: string[]): string {
  const result = text(value); if (!values.includes(result)) throw new Error("invalid_topology"); return result;
}
function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error("invalid_topology"); return value;
}
export function parseTopology(value: unknown): Topology | null {
  if (value === undefined || value === null) return null;
  const root = object(value); if (root.schema_version !== 1) throw new Error("invalid_topology");
  const nodes = list(root.nodes, 50).map(raw => {
    const row = object(raw);
    const nullable = (key: string) => row[key] == null ? null : text(row[key]);
    return { id: text(row.id), logical_name: text(row.logical_name), lifecycle: choice(row.lifecycle, lifecycles),
      public_ip: nullable("public_ip"), seller: nullable("seller"), region: nullable("region"), cost: nullable("cost"),
      seller_source: nullable("seller_source"), seller_checked_at: nullable("seller_checked_at"), cost_source: nullable("cost_source"), cost_checked_at: nullable("cost_checked_at"), network_operator: nullable("network_operator"), asn: nullable("asn"),
      dns: list(row.dns, 30).map(text), services: list(row.services, 30).map(text),
      observations: list(row.observations, 80).map(rawObservation => {
        const o = object(rawObservation), ttl = o.ttl_seconds;
        if (typeof ttl !== "number" || !Number.isInteger(ttl) || ttl < 1 || ttl > 86400) throw new Error("invalid_topology");
        const at = text(o.observed_at); if (!Number.isFinite(Date.parse(at))) throw new Error("invalid_topology");
        return { key: text(o.key), value: text(o.value), source: text(o.source), observed_at: at, ttl_seconds: ttl,
          state: choice(o.state, ["OK", "DEGRADED", "FAILED", "UNKNOWN", "STOPPED", "MAINTENANCE"]) };
      }),
    };
  });
  const ids = new Set(nodes.map(n => n.id)); if (ids.size !== nodes.length || !ids.size) throw new Error("invalid_topology");
  const links = list(root.links, 100).map(raw => {
    const row = object(raw), from = text(row.from), to = text(row.to);
    if (!ids.has(from) || !ids.has(to)) throw new Error("invalid_topology");
    return { from, to, kind: choice(row.kind, ["https", "origin", "replication", "authority", "fleet", "vpn", "external"]), lifecycle: choice(row.lifecycle, lifecycles), evidence: choice(row.evidence, ["configured", "observed", "planned"]) };
  });
  return { nodes, links };
}
export function observationState(o: Observation, now: number, unavailable = false): string {
  const age = now - Date.parse(o.observed_at);
  return unavailable || !Number.isFinite(age) || age < 0 || age > o.ttl_seconds * 1000 ? "UNKNOWN" : o.state;
}
export function quorumStatus(topology: Topology | null | undefined, now: number, unavailable = false): string {
  const states = topology?.nodes.flatMap(node => node.observations.filter(o => o.key === "etcd_majority").map(o => observationState(o, now, unavailable))) ?? [];
  if (states.includes("FAILED")) return "Не подтверждено";
  if (states.includes("DEGRADED")) return "Есть, без запаса";
  if (states.includes("OK")) return "Подтверждено";
  return "Нет свежих данных";
}
