import { expect, it } from "vitest";
import { supportDiagnostics, supportFailureCode } from "../support/model";
import type { DiagnosticSnapshot } from "../vpn/diagnostics";
import fixture from "./fixtures/support-windows-v4.json";

it("serializes a lost connection into the shared backend-validated v4 fixture", () => {
  const result = supportDiagnostics(
    "0.37.0",
    "1.5.0",
    null,
    {
      phase: "FAILED",
      backend: "NONE",
      tunnel: "DOWN",
      failure_code: "VPN_CONNECTION_LOST",
    },
    fixture.logs as DiagnosticSnapshot,
  );
  expect({
    ...result,
    collected_at: fixture.collected_at,
    language: fixture.language,
    timezone: fixture.timezone,
  }).toEqual({ ...fixture, connection_statistics: [] });
});

it.each([
  ["VPN_DNS_FAILED", "DNS_FAILED"],
  ["VPN_HTTPS_FAILED", "HTTPS_CHECK_FAILED"],
  ["VPN_EGRESS_MISMATCH", "EGRESS_MISMATCH"],
  ["VPN_TUNNEL_DOWN", "RUNTIME_UNAVAILABLE"],
  ["CLEANUP_FAILED", "UNKNOWN"],
  ["VPN_ACCESS_ENDED", "UNKNOWN"],
  ["toString", "UNKNOWN"],
  ["raw private exception https://example.test", "UNKNOWN"],
  ["DNS_FAILED", "DNS_FAILED"],
  [null, null],
])(
  "normalizes %s without sending unsupported codes or raw text",
  (raw, expected) => {
    expect(supportFailureCode(raw)).toBe(expected);
  },
);
