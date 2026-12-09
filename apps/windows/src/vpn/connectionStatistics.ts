import { version } from "../../package.json";
import { connectionMethods } from "./catalog";
import { ATTEMPT_TIMEOUT_MS, CONNECTION_POLICY } from "./connectionPolicy";
import { diagnosticCode, type VpnDiagnosticEvent } from "./diagnostics";

export const STATISTICS_KEY = "prettylisavpn:connection-statistics:v1";
const MAX_SAMPLES = 200;
const RETENTION_MS = 30 * 86_400_000;
const stages = [
  "PREPARE",
  "ADMISSION",
  "PROVISIONING",
  "RUNTIME_START",
  "VERIFY",
  "DNS",
  "HTTPS",
  "EGRESS",
] as const;
type Stage = (typeof stages)[number];
type Outcome =
  "SUCCESS" | "FAILURE" | "CANCELLED" | "TIMEOUT" | "INTERRUPTED" | "PENDING";
interface StageSample {
  stage: Stage;
  outcome: "SUCCESS" | "FAILURE" | "CANCELLED" | "TIMEOUT";
  duration_ms: number;
  timeout_ms: number | null;
  code: string | null;
}
type Environment = "testing" | "production" | "unknown";
export interface ConnectionSample {
  environment: Environment;
  day: string;
  version: string;
  policy: string;
  method: string;
  outcome: Outcome;
  duration_ms: number;
  timeout_ms: number;
  stages: readonly StageSample[];
  dropped_stages: number;
}
type StoragePort = Pick<Storage, "getItem" | "setItem">;
const number = (value: unknown, max = 604_800_000): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= max;

// Closed projection on BOTH write and restore. No owner/session/attempt IDs or free text persist.
function restore(value: unknown): ConnectionSample | null {
  if (!value || typeof value !== "object") return null;
  const row = value as ConnectionSample;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(row.day ?? "") ||
    !Number.isFinite(Date.parse(row.day)) ||
    !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(row.version ?? "") ||
    row.policy !== CONNECTION_POLICY ||
    !["testing", "production", "unknown"].includes(row.environment) ||
    !connectionMethods.some((m) => m.id === row.method) ||
    ![
      "SUCCESS",
      "FAILURE",
      "CANCELLED",
      "TIMEOUT",
      "INTERRUPTED",
      "PENDING",
    ].includes(row.outcome) ||
    !number(row.duration_ms) ||
    row.timeout_ms !== ATTEMPT_TIMEOUT_MS ||
    !number(row.dropped_stages) ||
    !Array.isArray(row.stages) ||
    row.stages.length > 16
  )
    return null;
  const safeStages: StageSample[] = [];
  for (const stage of row.stages) {
    if (
      !stage ||
      !stages.includes(stage.stage) ||
      !["SUCCESS", "FAILURE", "CANCELLED", "TIMEOUT"].includes(stage.outcome) ||
      !number(stage.duration_ms) ||
      !(stage.timeout_ms === null || number(stage.timeout_ms, 120_000))
    )
      return null;
    safeStages.push({
      stage: stage.stage,
      outcome: stage.outcome,
      duration_ms: stage.duration_ms,
      timeout_ms: stage.timeout_ms,
      code: stage.code === null ? null : diagnosticCode(stage.code),
    });
  }
  return {
    environment: row.environment,
    day: row.day,
    version: row.version,
    policy: row.policy,
    method: row.method,
    outcome: row.outcome === "PENDING" ? "INTERRUPTED" : row.outcome,
    duration_ms: row.duration_ms,
    timeout_ms: row.timeout_ms,
    stages: safeStages,
    dropped_stages: row.dropped_stages,
  };
}

export function createConnectionStatistics(
  storage: StoragePort | null = null,
  now = Date.now,
  environment: Environment = "unknown",
) {
  let samples: readonly ConnectionSample[] = [];
  const pending = new Map<string, ConnectionSample>();
  const listeners = new Set<() => void>();
  const retain = (rows: readonly ConnectionSample[]) =>
    rows
      .filter((row) => {
        const day = Date.parse(row.day);
        return day >= now() - RETENTION_MS && day <= now();
      })
      .slice(-MAX_SAMPLES);
  const persist = () => {
    try {
      storage?.setItem(
        STATISTICS_KEY,
        JSON.stringify({ schema_version: 1, samples }),
      );
    } catch {
      /* Optional local diagnostics never affect VPN. */
    }
  };
  try {
    const raw = storage?.getItem(STATISTICS_KEY);
    if (raw && raw.length <= 1_048_576) {
      const parsed = JSON.parse(raw);
      if (
        parsed.schema_version === 1 &&
        Array.isArray(parsed.samples) &&
        parsed.samples.length <= MAX_SAMPLES
      )
        samples = retain(
          parsed.samples
            .map(restore)
            .filter(
              (row: ConnectionSample | null): row is ConnectionSample =>
                row !== null,
            ),
        );
    }
  } catch {
    /* Ignore corrupt or unavailable local storage. */
  }
  persist();
  function update(rows: readonly ConnectionSample[]) {
    samples = retain(rows);
    for (const [id, row] of pending)
      if (!samples.includes(row)) pending.delete(id);
    persist();
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* Optional UI. */
      }
    }
  }
  return {
    current: () => samples,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      pending.clear();
      update([]);
    },
    // Account changes must not turn old, unfinished traces into new-account data.
    interrupt() {
      const interrupted = new Set(pending.values());
      pending.clear();
      update(
        samples.map((row) =>
          interrupted.has(row) ? { ...row, outcome: "INTERRUPTED" } : row,
        ),
      );
    },
    export() {
      update(samples);
      return {
        schema_version: 1,
        kind: "connection_statistics",
        platform: "WINDOWS",
        collected_at: new Date(now()).toISOString(),
        retention_days: 30,
        capacity: MAX_SAMPLES,
        samples,
      };
    },
    record(event: VpnDiagnosticEvent) {
      if (event.stage === "CONNECTION" && event.outcome === "STARTED") {
        if (
          pending.has(event.attempt_id) ||
          !connectionMethods.some((m) => m.id === event.method)
        )
          return;
        const row: ConnectionSample = {
          environment,
          day: new Date(now()).toISOString().slice(0, 10),
          version,
          policy: CONNECTION_POLICY,
          method: event.method,
          outcome: "PENDING",
          duration_ms: 0,
          timeout_ms: ATTEMPT_TIMEOUT_MS,
          stages: [],
          dropped_stages: 0,
        };
        pending.set(event.attempt_id, row);
        update([...samples, row]);
        return;
      }
      const row = pending.get(event.attempt_id);
      // Health probes after connection and startup cleanup are not setup samples.
      if (!row || event.outcome === "STARTED") return;
      const timedOut =
        event.outcome !== "SUCCESS" &&
        event.outcome !== "CANCELLED" &&
        (event.code?.includes("TIMEOUT") ||
          (event.timeout_ms !== null && event.duration_ms >= event.timeout_ms));
      const outcome = timedOut ? "TIMEOUT" : event.outcome;
      let next: ConnectionSample;
      if (event.stage === "CONNECTION") {
        next = {
          ...row,
          outcome:
            outcome === "FAILURE" &&
            row.stages.some((s) => s.outcome === "TIMEOUT")
              ? "TIMEOUT"
              : outcome,
          duration_ms: event.elapsed_ms,
        };
        pending.delete(event.attempt_id);
      } else if (stages.includes(event.stage as Stage)) {
        const stage: StageSample = {
          stage: event.stage as Stage,
          outcome,
          duration_ms: event.duration_ms,
          timeout_ms: event.timeout_ms,
          code: event.code,
        };
        next = {
          ...row,
          duration_ms: event.elapsed_ms,
          stages: [...row.stages, stage].slice(-16),
          dropped_stages:
            row.dropped_stages + (row.stages.length === 16 ? 1 : 0),
        };
        pending.set(event.attempt_id, next);
      } else return;
      update(samples.map((sample) => (sample === row ? next : sample)));
    },
  };
}
export type ConnectionStatistics = ReturnType<
  typeof createConnectionStatistics
>;

export function createDeviceConnectionStatistics(baseUrl: string) {
  const environment: Environment =
    baseUrl === "https://api.prettylisavpn.com"
      ? "production"
      : baseUrl === "https://api.test.prettylisavpn.com"
        ? "testing"
        : "unknown";
  try {
    return createConnectionStatistics(
      globalThis.localStorage,
      Date.now,
      environment,
    );
  } catch {
    return createConnectionStatistics(null, Date.now, environment);
  }
}
