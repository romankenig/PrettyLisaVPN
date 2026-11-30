import type { Phase } from "./model";
import type { PrivateState } from "./controller";

export const diagnosticCodes = [
  "NETWORK_ERROR",
  "EGRESS_MISMATCH",
  "PROXY_CONTROL_LOST",
  "PRIVACY_CONTROL_LOST",
  "VPN_SESSION_EXPIRED",
  "CONNECTION_TIMEOUT",
  "VPN_CLEANUP_PENDING",
  "SERVICE_UNAVAILABLE",
  "INVALID_RESPONSE",
  "SIGN_IN_REQUIRED",
  "REQUEST_FAILED",
] as const;
export interface DiagnosticEvent {
  at: string;
  phase: Phase;
  code: (typeof diagnosticCodes)[number] | null;
}
export function diagnosticEvent(state: PrivateState): DiagnosticEvent {
  return {
    at: new Date().toISOString(),
    phase: state.phase,
    code: state.error
      ? (diagnosticCodes.find((code) => code === state.error) ??
        "REQUEST_FAILED")
      : null,
  };
}
export function collectDiagnostics(
  state: PrivateState,
  version: string | undefined,
  language: string,
) {
  const safeVersion = (value: string | null | undefined) =>
    value &&
    /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?$/.test(value) &&
    value.length <= 160
      ? value
      : null;
  return {
    schema_version: 3,
    platform: "CHROME_EXTENSION",
    collected_at: new Date().toISOString(),
    frontend_version: safeVersion(version),
    backend_version: safeVersion(state.backend),
    language: ["ru", "en", "de", "fr", "es", "zh"].includes(language)
      ? language
      : "en",
    timezone: "UTC",
    plan: state.account?.plan === "DEMO" ? null : (state.account?.plan ?? null),
    auth_session_id: state.session?.session_id ?? null,
    vpn: {
      phase: state.phase === "VERIFYING" ? "VERIFYING_INTERNET" : state.phase,
      backend: state.lease ? "ACTIVE" : "NONE",
      tunnel: state.phase === "CONNECTED" ? "UP" : "UNKNOWN",
      session_id: state.lease?.id ?? null,
      failure_code:
        state.error === "NETWORK_ERROR"
          ? "SERVER_UNREACHABLE"
          : state.error === "EGRESS_MISMATCH"
            ? "EGRESS_MISMATCH"
            : state.error
              ? "UNKNOWN"
              : null,
    },
    events: (state.diagnostics ?? [])
      .slice(-100)
      .map(({ at, phase, code }) => ({ at, phase, code })),
  };
}
export type ChromeDiagnostics = ReturnType<typeof collectDiagnostics>;
