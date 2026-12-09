import type { ConnectionStatistics } from "./connectionStatistics";
import { connectionMethods } from "./catalog";

export const diagnosticCodes = [
  "UNKNOWN",
  "CANCELLED",
  "VPN_CONNECTION_LOST",
  "VPN_TUNNEL_DOWN",
  "VPN_DNS_FAILED",
  "VPN_DNS_TIMEOUT",
  "VPN_HTTPS_FAILED",
  "VPN_HTTPS_TIMEOUT",
  "VPN_HTTP_REJECTED",
  "VPN_PROBE_INVALID_RESPONSE",
  "VPN_EGRESS_MISMATCH",
  "VPN_VERIFICATION_FAILED",
  "VPN_NETWORK_ERROR",
  "VPN_SERVER_UNAVAILABLE",
  "VPN_SETUP_TIMEOUT",
  "VPN_SETUP_FAILED",
  "VPN_INVALID_RESPONSE",
  "VPN_INVALID_CONFIGURATION",
  "VPN_ACCESS_ENDED",
  "VPN_SESSION_EXPIRED",
  "VPN_HEARTBEAT_EXPIRED",
  "VPN_CLEANUP_PENDING",
  "CLEANUP_FAILED",
  "ENGINE_UNAVAILABLE",
  "ENGINE_TIMEOUT",
  "ENGINE_INVALID_RESPONSE",
  "ENGINE_START_FAILED",
  "ENGINE_CLEANUP_FAILED",
  "ENGINE_CLEANUP_REQUIRED",
  "ENGINE_OWNER_MISMATCH",
  "WIREGUARD_UNAVAILABLE",
  "VPN_SERVICE_UNAVAILABLE",
  "VPN_CONFLICT",
  "VPN_DNS_CACHE_FAILED",
  "AUTH_INVALID",
  "DEVICE_REVOKED",
  "ACCOUNT_UNAVAILABLE",
  "FREE_QUOTA_EXHAUSTED",
  "FREE_DAILY_LIMIT_REACHED",
  "FREE_QUOTA_RESERVED",
  "DEMO_QUOTA_EXHAUSTED",
  "REGISTRATION_REQUIRED",
] as const;
export type DiagnosticCode = (typeof diagnosticCodes)[number];
export type DiagnosticStage =
  | "CONNECTION"
  | "PREPARE"
  | "ADMISSION"
  | "PROVISIONING"
  | "RUNTIME_START"
  | "RUNTIME_STATUS"
  | "VERIFY"
  | "DNS"
  | "HTTPS"
  | "EGRESS"
  | "HEARTBEAT"
  | "CLEANUP_LOCAL"
  | "CLEANUP_REMOTE";
export type DiagnosticOutcome = "STARTED" | "SUCCESS" | "FAILURE" | "CANCELLED";
export interface VpnDiagnosticEvent {
  readonly at: string;
  readonly elapsed_ms: number;
  readonly duration_ms: number;
  readonly attempt_id: string;
  readonly session_id: string | null;
  readonly method: string;
  readonly stage: DiagnosticStage;
  readonly outcome: DiagnosticOutcome;
  readonly code: DiagnosticCode | null;
  readonly timeout_ms: number | null;
  readonly http_status_class: number | null;
  readonly consecutive_failures: number;
}
export interface DiagnosticSnapshot {
  readonly events: readonly VpnDiagnosticEvent[];
  readonly last_failure: VpnDiagnosticEvent | null;
  readonly dropped_events: number;
}
export const emptyDiagnosticSnapshot: DiagnosticSnapshot = Object.freeze({
  events: Object.freeze([]),
  last_failure: null,
  dropped_events: 0,
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bounded = (value: number, max = 604_800_000) =>
  Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0;
export function diagnosticCode(error: unknown): DiagnosticCode {
  const value = error instanceof Error ? error.message : error;
  return diagnosticCodes.includes(value as DiagnosticCode)
    ? (value as DiagnosticCode)
    : "UNKNOWN";
}
export function createVpnDiagnosticJournal(statistics?: ConnectionStatistics) {
  let owner: string | null = null;
  let generation = 0;
  let snapshot = emptyDiagnosticSnapshot;
  const listeners = new Set<() => void>();
  function notify() {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* Diagnostics cannot break VPN. */
      }
    }
  }
  return {
    statistics,
    current: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOwner(value: string | null) {
      if (owner === value) return;
      statistics?.interrupt();
      owner = value;
      generation++;
      snapshot = emptyDiagnosticSnapshot;
      notify();
    },
    begin(method: string) {
      const revision = generation;
      const start = performance.now();
      const attempt = crypto.randomUUID();
      const safeMethod = connectionMethods.some((item) => item.id === method)
        ? method
        : "unknown";
      let session: string | null = null;
      return {
        setSession(id: string | null) {
          session = id && uuid.test(id) ? id : null;
        },
        record(
          stage: DiagnosticStage,
          outcome: DiagnosticOutcome,
          data: {
            duration_ms?: number;
            code?: unknown;
            timeout_ms?: number;
            http_status_class?: number;
            consecutive_failures?: number;
            fatal?: boolean;
          } = {},
        ) {
          if (!owner || revision !== generation) return;
          // Explicit projection: no exception text, credentials or config can be serialized.
          const event: VpnDiagnosticEvent = Object.freeze({
            at: new Date().toISOString(),
            elapsed_ms: bounded(performance.now() - start),
            duration_ms: bounded(data.duration_ms ?? 0),
            attempt_id: attempt,
            session_id: session,
            method: safeMethod,
            stage,
            outcome,
            code: data.code == null ? null : diagnosticCode(data.code),
            timeout_ms:
              data.timeout_ms == null
                ? null
                : bounded(data.timeout_ms, 120_000),
            http_status_class: [1, 2, 3, 4, 5].includes(
              data.http_status_class ?? 0,
            )
              ? data.http_status_class!
              : null,
            consecutive_failures: bounded(data.consecutive_failures ?? 0, 100),
          });
          try {
            statistics?.record(event);
          } catch {
            /* Optional diagnostics. */
          }
          const all = [...snapshot.events, event];
          snapshot = Object.freeze({
            events: Object.freeze(all.slice(-100)),
            last_failure:
              data.fatal && outcome === "FAILURE"
                ? event
                : snapshot.last_failure,
            dropped_events: bounded(
              snapshot.dropped_events + Math.max(0, all.length - 100),
              2_147_483_647,
            ),
          });
          notify();
        },
      };
    },
  };
}
export type VpnDiagnosticJournal = ReturnType<
  typeof createVpnDiagnosticJournal
>;
export type DiagnosticTrace = ReturnType<VpnDiagnosticJournal["begin"]>;

export interface NativeProbeEvent {
  stage: "DNS" | "HTTPS" | "EGRESS";
  outcome: "SUCCESS" | "FAILURE";
  duration_ms: number;
  code: string | null;
  timeout_ms: number | null;
  http_status_class: number | null;
}
export type ProbeObserver = (event: NativeProbeEvent) => void;
