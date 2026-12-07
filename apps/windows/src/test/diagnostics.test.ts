import { afterEach, expect, it, vi } from "vitest";
import { createVpnDiagnosticJournal } from "../vpn/diagnostics";
import { createVpnConnectionManager } from "../vpn/connection";

afterEach(() => vi.useRealTimers());
it("bounds history, retains a separate failure and freezes earlier support snapshots", () => {
  vi.useFakeTimers();
  const journal = createVpnDiagnosticJournal();
  journal.setOwner("account");
  const trace = journal.begin("wireguard_relay");
  const session = crypto.randomUUID();
  trace.setSession(session);
  vi.advanceTimersByTime(2400);
  trace.record("CONNECTION", "FAILURE", {
    code: "VPN_DNS_TIMEOUT",
    fatal: true,
  });
  const frozen = journal.current();
  for (let i = 0; i < 105; i++) trace.record("HEARTBEAT", "SUCCESS");
  expect(frozen.events).toHaveLength(1);
  expect(journal.current().events).toHaveLength(100);
  expect(journal.current().dropped_events).toBe(6);
  expect(journal.current().last_failure).toMatchObject({
    session_id: session,
    code: "VPN_DNS_TIMEOUT",
    elapsed_ms: 2400,
  });
  expect(Object.isFrozen(frozen.events)).toBe(true);
});
it("clears on manager owner changes and disposal and rejects late events from the old owner", () => {
  const journal = createVpnDiagnosticJournal();
  const manager = createVpnConnectionManager(
    [],
    undefined,
    undefined,
    undefined,
    journal,
  );
  manager.setOwner!("first");
  const trace = journal.begin("wireguard");
  trace.record("DNS", "FAILURE", { code: "VPN_DNS_TIMEOUT" });
  manager.setOwner!("second");
  trace.record("HTTPS", "SUCCESS");
  expect(journal.current().events).toEqual([]);
  journal.begin("sstp").record("CONNECTION", "STARTED");
  manager.dispose();
  expect(journal.current().events).toEqual([]);
});
it("projects fixed fields and codes and isolates failing observers", () => {
  const journal = createVpnDiagnosticJournal();
  journal.setOwner("account");
  journal.subscribe(() => {
    throw new Error("observer failed");
  });
  const trace = journal.begin("https://secret.example");
  trace.setSession("private-token");
  expect(() =>
    trace.record("HTTPS", "FAILURE", {
      code: new Error("private-token"),
      duration_ms: Infinity,
      http_status_class: 42,
    }),
  ).not.toThrow();
  const event = journal.current().events[0];
  expect(event).toMatchObject({
    method: "unknown",
    code: "UNKNOWN",
    session_id: null,
    duration_ms: 0,
    http_status_class: null,
  });
  expect(JSON.stringify(event)).not.toMatch(/secret|private-token|observer/);
});
