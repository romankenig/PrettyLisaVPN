import { test } from "node:test";
import assert from "node:assert/strict";
import { backendDayMarkers, backendHistory, emptyHttpCounts, httpAvailability, httpHourState, observationIsFresh, parseBackendAvailability, sumHttpCounts } from "../src/backendStatus.ts";
import { reportPage } from "../src/reportRoutes.ts";

const at = "2026-11-28T12:00:00.000Z";
function fixture() {
  const services = () => ({ api: emptyHttpCounts(), website: emptyHttpCounts() });
  return {
    schema_version: 1, generated_at: at, auto_failover: false,
    backup: { state: "UNKNOWN", last_success_at: null },
    nodes: [
      { id: "timeweb", name: "Timeweb", preferred_role: "PRIMARY", state: "ACTIVE", observed_at: at, backend_version: "1.2.0", ready: true, replication_lag_bytes: null, hours: [{ at, requests: services(), probes: services() }] },
      { id: "netcup", name: "Netcup", preferred_role: "RESERVE", state: "STANDBY", observed_at: at, backend_version: null, ready: false, replication_lag_bytes: 0, hours: [] },
    ], events: [],
  };
}

test("new page has a distinct route, with trailing slash supported", () => {
  assert.equal(reportPage("/dashboard/backend-availability"), "backend");
  assert.equal(reportPage("/dashboard/backend-availability/"), "backend");
  assert.equal(reportPage("/dashboard/"), "servers");
});

test("rehearsal evidence is explicit and missing phase never means production", () => {
  assert.equal(parseBackendAvailability(fixture()).deployment_phase, "unknown");
  assert.equal(parseBackendAvailability({ ...fixture(), deployment_phase: "rehearsal" }).deployment_phase, "rehearsal");
  assert.throws(() => parseBackendAvailability({ ...fixture(), deployment_phase: "assumed-production" }));
});

test("idle reserve and rejected requests cannot become artificial success", () => {
  const snapshot = parseBackendAvailability(fixture());
  assert.equal(backendHistory(snapshot.nodes[1], at, "requests", "api").length, 168);
  assert.ok(backendHistory(snapshot.nodes[1], at, "requests", "api").every(hour => hour.state === "UNKNOWN"));
  const rejected = { ...emptyHttpCounts(), rejected: 30 };
  assert.equal(httpAvailability(rejected), null);
  assert.equal(httpHourState(rejected), "UNKNOWN");
});

test("a partial outage is weighted by requests, never by averages of percentages", () => {
  const summary = sumHttpCounts([{ ...emptyHttpCounts(), ok: 99 }, { ...emptyHttpCounts(), failed: 1, rejected: 100 }]);
  assert.equal(httpAvailability(summary), 99);
  assert.equal(httpHourState(summary), "DEGRADED");
  assert.equal(httpHourState({ ...emptyHttpCounts(), failed: 2 }), "FAILED");
});

test("website and API, probes and real traffic remain independent", () => {
  const raw = fixture();
  raw.nodes[0].hours[0].probes.api.ok = 2;
  raw.nodes[0].hours[0].requests.website.failed = 3;
  const snapshot = parseBackendAvailability(raw), node = snapshot.nodes[0];
  assert.equal(backendHistory(node, at, "probes", "api").at(-1)?.state, "HEALTHY");
  assert.equal(backendHistory(node, at, "requests", "website").at(-1)?.state, "FAILED");
  assert.equal(backendHistory(node, at, "requests", "api").at(-1)?.state, "UNKNOWN");
  assert.equal(backendHistory(node, at, "probes", "website").at(-1)?.state, "UNKNOWN");
});

test("UTC-hour gaps stay unknown and the unfinished current hour is marked", () => {
  const raw = fixture(); raw.nodes[0].hours[0].at = "2026-11-28T10:00:00.000Z"; raw.nodes[0].hours[0].probes.api.ok = 1;
  const snapshot = parseBackendAvailability(raw), hours = backendHistory(snapshot.nodes[0], at, "probes", "api");
  assert.equal(hours.at(-3)?.state, "HEALTHY");
  assert.equal(hours.at(-2)?.state, "UNKNOWN");
  assert.equal(hours.at(-1)?.current, true);
  assert.equal(hours.filter(hour => hour.current).length, 1);
});

test("freshness expires independently of continued HTTP success fetching old snapshots", () => {
  const time = Date.parse(at);
  assert.equal(observationIsFresh(at, time + 120000), true);
  assert.equal(observationIsFresh(at, time + 120001), false);
  assert.equal(observationIsFresh(at, time - 10001), false);
  assert.equal(observationIsFresh(null, time), false);
  assert.equal(observationIsFresh("not-a-date", time), false);
});

test("a stale snapshot never labels an old hour as current or fills new hours", () => {
  const raw = fixture(); raw.nodes[0].hours[0].probes.api.ok = 1;
  const snapshot = parseBackendAvailability(raw);
  const hours = backendHistory(snapshot.nodes[0], at, "probes", "api", Date.parse(at) + 2 * 3600000);
  assert.equal(hours.at(-3)?.state, "HEALTHY");
  assert.equal(hours.at(-3)?.current, false);
  assert.equal(hours.at(-1)?.state, "UNKNOWN");
  assert.equal(hours.at(-1)?.current, true);
});

test("malformed, duplicate, future and non-hour observations are rejected", () => {
  for (const mutate of [
    (raw: ReturnType<typeof fixture>) => { raw.nodes[0].hours.push(structuredClone(raw.nodes[0].hours[0])); },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[0].hours[0].at = "2026-11-28T13:00:00.000Z"; },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[0].hours[0].at = "2026-11-28T11:15:00.000Z"; },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[0].hours[0].probes.api.failed = -1; },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[0].hours[0].probes.api.ok = 0.5; },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[1].id = "timeweb"; },
    (raw: ReturnType<typeof fixture>) => { raw.nodes[1].preferred_role = "PRIMARY"; },
  ]) { const raw = fixture(); mutate(raw); assert.throws(() => parseBackendAvailability(raw)); }
  assert.throws(() => parseBackendAvailability({}));
  assert.throws(() => parseBackendAvailability({ ...fixture(), schema_version: 2 }));
});

test("missing version remains unavailable and unknown fields are not forwarded", () => {
  const result = parseBackendAvailability({ ...fixture(), private_payload: "must not propagate" });
  assert.equal(result.nodes[1].backend_version, null);
  assert.equal("private_payload" in result, false);
});


test("confirmed standby is neither HTTP success nor failure; history remains intact", () => {
  const waiting = { ...emptyHttpCounts(), standby: 20 };
  assert.equal(httpAvailability(waiting), null);
  assert.equal(httpHourState(waiting), "STANDBY");
  const combined = sumHttpCounts([waiting, { ...emptyHttpCounts(), failed: 5 }]);
  assert.equal(httpAvailability(combined), 0);
  assert.equal(combined.failed, 5);
  assert.equal(combined.standby, 20);
  assert.equal(httpHourState(combined), "FAILED");
});

test("legacy counters parse without standby and absent replication is unknown", () => {
  const raw = fixture();
  delete (raw.nodes[0].hours[0].probes.api as Partial<ReturnType<typeof emptyHttpCounts>>).standby;
  const parsed = parseBackendAvailability(raw);
  assert.equal(parsed.nodes[0].hours[0].probes.api.standby, 0);
  assert.equal(parsed.nodes[1].replica_healthy, null);
  assert.equal(parsed.role_accounting_since, null);
});

test("day labels use Moscow midnight boundaries and include today's date", () => {
  const parsed = parseBackendAvailability(fixture());
  const history = backendHistory(parsed.nodes[0], at, "probes", "api");
  const markers = backendDayMarkers(history);
  assert.equal(markers.at(-1)?.at, "2026-11-27T21:00:00.000Z");
  assert.ok(markers.slice(1).every(marker => marker.at.includes("T21:00:00")));
});
