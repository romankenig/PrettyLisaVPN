import type { Snapshot } from "./model";

// The server owns the budget. Interpolate its last observation without polling
// the API every second; active sessions on other devices consume the same budget.
export function remainingSeconds(state: Snapshot | null, now: number) {
  const account = state?.account;
  if (!account || !["DEMO", "FREE"].includes(account.plan)) return null;
  const quota = account.entitlements;
  const balance = quota?.free_seconds_usable ?? quota?.free_seconds_remaining;
  if (typeof balance !== "number" || !Number.isFinite(balance)) return null;
  const observed = Date.parse(quota?.quota_observed_at ?? "");
  const running = quota?.free_running_sessions;
  if (
    Number.isFinite(observed) &&
    typeof running === "number" &&
    running >= 0
  ) {
    const elapsed = Math.max(0, Math.floor((now - observed) / 1000));
    return Math.max(0, Math.floor(balance - elapsed * running));
  }
  // Compatible with older responses that expose only a balance and lease end.
  const expires = Date.parse(state?.expires ?? "");
  if (state?.phase === "CONNECTED" && Number.isFinite(expires))
    return Math.max(
      0,
      Math.min(Math.floor(balance), Math.ceil((expires - now) / 1000)),
    );
  return Math.max(0, Math.floor(balance));
}
