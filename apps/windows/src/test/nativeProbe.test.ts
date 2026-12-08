import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { verifyNativeTunnel } from "../vpn/nativeProbe";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
it.each(["VPN_DNS_TIMEOUT", "VPN_HTTPS_TIMEOUT", "VPN_HTTP_REJECTED"])(
  "retains native stage code %s",
  async (code) => {
    const stage = code === "VPN_DNS_TIMEOUT" ? "DNS" : "HTTPS";
    const event = {
      stage,
      outcome: "FAILURE",
      code,
      duration_ms: 2000,
      timeout_ms: 2000,
      http_status_class: code === "VPN_HTTP_REJECTED" ? 5 : null,
    };
    vi.mocked(invoke).mockResolvedValue({ verified: false, events: [event] });
    const observer = vi.fn();
    await expect(
      verifyNativeTunnel("id", "never-log-token", observer),
    ).rejects.toThrow(code);
    expect(observer).toHaveBeenCalledWith(event);
  },
);
it("does not turn a negative egress into success when the observer throws", async () => {
  vi.mocked(invoke).mockResolvedValue({
    verified: false,
    events: [
      { stage: "EGRESS", outcome: "FAILURE", code: "VPN_EGRESS_MISMATCH" },
    ],
  });
  expect(
    await verifyNativeTunnel("id", "token", () => {
      throw new Error("observer");
    }),
  ).toBe(false);
});
