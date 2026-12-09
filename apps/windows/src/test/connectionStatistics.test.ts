import { afterEach, expect, it, vi } from "vitest";
import {
  createConnectionStatistics,
  STATISTICS_KEY,
} from "../vpn/connectionStatistics";
import { createVpnDiagnosticJournal } from "../vpn/diagnostics";

afterEach(() => vi.useRealTimers());
const storage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};
function setup(store = storage()) {
  const statistics = createConnectionStatistics(store);
  const journal = createVpnDiagnosticJournal(statistics);
  journal.setOwner("private-account");
  return { statistics, journal, store };
}

it("retains complete setup stages across restarts without IDs, secrets or health bias", async () => {
  vi.useFakeTimers();
  const { statistics, journal, store } = setup();
  const trace = journal.begin("wireguard_relay");
  trace.setSession("123e4567-e89b-42d3-a456-426614174005");
  trace.record("CONNECTION", "STARTED");
  trace.record("ADMISSION", "SUCCESS", {
    duration_ms: 4000,
    timeout_ms: 15000,
  });
  trace.record("VERIFY", "SUCCESS", { duration_ms: 600, timeout_ms: 8000 });
  await vi.advanceTimersByTimeAsync(12_000);
  trace.record("CONNECTION", "SUCCESS");
  trace.record("HTTPS", "FAILURE", {
    code: "VPN_HTTPS_TIMEOUT",
    duration_ms: 4000,
  });
  trace.record("CONNECTION", "FAILURE", { code: "VPN_CONNECTION_LOST" });
  expect(statistics.current()).toHaveLength(1);
  expect(statistics.current()[0]).toMatchObject({
    outcome: "SUCCESS",
    duration_ms: 12000,
  });
  expect(statistics.current()[0].stages).toHaveLength(2);
  expect(createConnectionStatistics(store).current()).toEqual(
    statistics.current(),
  );
  expect(store.getItem(STATISTICS_KEY)).not.toMatch(
    /private-account|123e4567|attempt_id|session_id|https:|token|key/,
  );
});

it("separates timeouts, user cancellations, failure and interruption", () => {
  const { statistics, journal, store } = setup();
  for (const [outcome, code] of [
    ["FAILURE", "VPN_SETUP_TIMEOUT"],
    ["CANCELLED", "CANCELLED"],
    ["FAILURE", "VPN_NETWORK_ERROR"],
  ] as const) {
    const trace = journal.begin("wireguard");
    trace.record("CONNECTION", "STARTED");
    trace.record("CONNECTION", outcome, { code });
  }
  const pending = journal.begin("vmess");
  pending.record("CONNECTION", "STARTED");
  pending.record("PREPARE", "SUCCESS", { duration_ms: 150 });
  expect(
    createConnectionStatistics(store)
      .current()
      .map((row) => row.outcome),
  ).toEqual(["TIMEOUT", "CANCELLED", "FAILURE", "INTERRUPTED"]);
  journal.setOwner(null);
  pending.record("CONNECTION", "SUCCESS");
  expect(statistics.current().at(-1)?.outcome).toBe("INTERRUPTED");
});

it("bounds attempts, stage events and retention; clearing fences unfinished samples", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
  const { statistics, journal, store } = setup();
  const old = journal.begin("wireguard");
  old.record("CONNECTION", "STARTED");
  old.record("CONNECTION", "SUCCESS");
  vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
  expect(statistics.export().samples).toHaveLength(0);
  for (let i = 0; i < 205; i++) {
    const trace = journal.begin("wireguard");
    trace.record("CONNECTION", "STARTED");
    for (let j = 0; j < 18; j++)
      trace.record("HTTPS", "FAILURE", {
        code: "VPN_HTTPS_TIMEOUT",
        duration_ms: 4000,
      });
    trace.record("CONNECTION", "FAILURE", { code: "VPN_VERIFICATION_FAILED" });
  }
  expect(statistics.current()).toHaveLength(200);
  expect(statistics.current()[0].stages).toHaveLength(16);
  expect(statistics.current()[0].dropped_stages).toBe(2);
  expect(JSON.stringify(statistics.export(), null, 2).length).toBeLessThan(
    2_097_152,
  );
  const pending = journal.begin("wireguard");
  pending.record("CONNECTION", "STARTED");
  statistics.clear();
  pending.record("CONNECTION", "SUCCESS");
  expect(createConnectionStatistics(store).current()).toEqual([]);
});

it("rejects malformed storage, strips unknown fields and cannot break VPN when storage fails", () => {
  const { journal, statistics, store } = setup();
  const trace = journal.begin("wireguard");
  trace.record("CONNECTION", "STARTED");
  trace.record("PREPARE", "FAILURE", {
    code: "https://secret.example?token=secret",
  });
  trace.record("CONNECTION", "FAILURE");
  const raw = JSON.parse(store.getItem(STATISTICS_KEY)!);
  raw.secret = "secret";
  raw.samples[0].secret = "secret";
  raw.samples[0].stages[0].secret = "secret";
  store.setItem(STATISTICS_KEY, JSON.stringify(raw));
  expect(
    JSON.stringify(createConnectionStatistics(store).export()),
  ).not.toMatch(/secret/);
  store.setItem(STATISTICS_KEY, "broken");
  expect(createConnectionStatistics(store).current()).toEqual([]);
  const failing = createConnectionStatistics({
    getItem: () => {
      throw Error("denied");
    },
    setItem: () => {
      throw Error("full");
    },
  });
  const logs = createVpnDiagnosticJournal(failing);
  logs.setOwner("owner");
  const attempt = logs.begin("wireguard");
  attempt.record("CONNECTION", "STARTED");
  attempt.record("CONNECTION", "SUCCESS");
  expect(failing.current()[0].outcome).toBe("SUCCESS");
  expect(statistics.current()[0].stages[0].code).toBe("UNKNOWN");
});

it("labels testing and production without retaining server addresses", () => {
  for (const environment of ["testing", "production"] as const) {
    const statistics = createConnectionStatistics(
      storage(),
      Date.now,
      environment,
    );
    const journal = createVpnDiagnosticJournal(statistics);
    journal.setOwner("owner");
    const trace = journal.begin("wireguard");
    trace.record("CONNECTION", "STARTED");
    trace.record("CONNECTION", "SUCCESS");
    expect(statistics.current()[0].environment).toBe(environment);
    expect(JSON.stringify(statistics.export())).not.toMatch(/https:|api\./);
  }
});
