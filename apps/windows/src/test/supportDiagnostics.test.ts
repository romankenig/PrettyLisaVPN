import { expect, it } from "vitest";
import { supportDiagnostics, supportFailureCode } from "../support/model";
import fixture from "./fixtures/support-windows-v1.json";

it("serializes a lost connection into the shared backend-validated v1 fixture", () => {
  const result = supportDiagnostics("0.36.1", "1.4.1", null, {
    phase: "FAILED",
    backend: "NONE",
    tunnel: "DOWN",
    failure_code: "VPN_CONNECTION_LOST",
  });
  expect({
    ...result,
    collected_at: fixture.collected_at,
    language: fixture.language,
    timezone: fixture.timezone,
  }).toEqual(fixture);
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
