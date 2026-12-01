import { describe, expect, it } from "vitest";
import { remainingSeconds } from "./quota";
import type { Snapshot } from "./model";

const now = Date.parse("2026-12-01T12:00:00Z");
function snapshot(running = 1): Snapshot {
  return {
    phase: "CONNECTED",
    account: {
      plan: "DEMO",
      entitlements: {
        free_seconds_usable: 862,
        free_running_sessions: running,
        quota_observed_at: new Date(now).toISOString(),
      },
    },
  } as Snapshot;
}
describe("live quota display", () => {
  it("counts each second and catches up after popup suspension", () => {
    expect(remainingSeconds(snapshot(), now)).toBe(862);
    expect(remainingSeconds(snapshot(), now + 1000)).toBe(861);
    expect(remainingSeconds(snapshot(), now + 70000)).toBe(792);
  });
  it("uses all running devices and freezes after confirmed stop", () => {
    expect(remainingSeconds(snapshot(2), now + 5000)).toBe(852);
    expect(remainingSeconds(snapshot(0), now + 5000)).toBe(862);
  });
  it("clamps elapsed time and exhausted budgets", () => {
    expect(remainingSeconds(snapshot(), now - 1000)).toBe(862);
    expect(remainingSeconds(snapshot(), now + 900000)).toBe(0);
  });
  it("reconciles fresh quota and never invents a paid countdown", () => {
    const state = snapshot();
    state.account!.entitlements!.free_seconds_usable = 400;
    state.account!.entitlements!.quota_observed_at = new Date(
      now + 2000,
    ).toISOString();
    expect(remainingSeconds(state, now + 4000)).toBe(398);
    state.account!.plan = "PREMIUM";
    expect(remainingSeconds(state, now + 4000)).toBeNull();
  });
  it("supports old responses and an absent account", () => {
    const state = snapshot();
    delete state.account!.entitlements!.quota_observed_at;
    state.expires = new Date(now + 60000).toISOString();
    expect(remainingSeconds(state, now + 1000)).toBe(59);
    state.phase = "DISCONNECTED";
    expect(remainingSeconds(state, now + 1000)).toBe(862);
    expect(remainingSeconds(null, now)).toBeNull();
  });
});
