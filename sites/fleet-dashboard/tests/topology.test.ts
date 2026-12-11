import { test } from "node:test";
import assert from "node:assert/strict";
import { observationState, parseTopology, quorumStatus } from "../src/topology.ts";
const at = "2026-12-10T12:00:00Z";
const metric = { key: "guard", value: "STANDBY", source: "local:guard", observed_at: at, ttl_seconds: 120, state: "OK" };
function fixture() { return { schema_version: 1, nodes: [{ id: "old-b", logical_name: "B", lifecycle: "active", public_ip: "192.0.2.1", dns: [], services: [], observations: [metric], secret: "not forwarded" }], links: [] }; }
test("absent topology preserves legacy history; secrets never enter the view model", () => {
  assert.equal(parseTopology(undefined), null);
  assert.ok(!JSON.stringify(parseTopology(fixture())).includes("not forwarded"));
});
test("missing, stale, future and unavailable observations never become healthy", () => {
  assert.equal(observationState(metric, Date.parse(at) + 120001), "UNKNOWN");
  assert.equal(observationState(metric, Date.parse(at) - 1), "UNKNOWN");
  assert.equal(observationState(metric, Date.parse(at), true), "UNKNOWN");
  assert.equal(observationState(metric, Date.parse(at)), "OK");
});
test("physical replacement preserves distinct history and explicit lifecycle", () => {
  const value = fixture(); value.nodes[0].lifecycle = "retired";
  value.nodes.push({ ...value.nodes[0], id: "new-b", lifecycle: "prepared", public_ip: "192.0.2.2", observations: [] });
  const parsed = parseTopology(value)!;
  assert.equal(parsed.nodes[0].observations.length, 1);
  assert.equal(parsed.nodes[1].observations.length, 0);
  assert.equal(parsed.nodes[1].lifecycle, "prepared");
});
test("all failure states stay distinguishable independently of color", () => {
  for (const state of ["FAILED", "DEGRADED", "STOPPED", "MAINTENANCE", "UNKNOWN"]) {
    const value = fixture(); value.nodes[0].observations[0] = { ...metric, state };
    assert.equal(observationState(parseTopology(value)!.nodes[0].observations[0], Date.parse(at)), state);
  }
});
test("unknown link endpoints and invented statuses fail closed", () => {
  assert.throws(() => parseTopology({ ...fixture(), links: [{ from: "old-b", to: "invented", kind: "origin", evidence: "observed", lifecycle: "active" }] }));
  const value = fixture(); value.nodes[0].observations[0] = { ...metric, state: "HEALTHY_BY_ASSUMPTION" };
  assert.throws(() => parseTopology(value));
});
test("quorum keeps lost spare capacity, loss of majority and missing evidence distinct", () => {
  for (const [state, expected] of [["OK", "Подтверждено"], ["DEGRADED", "Есть, без запаса"], ["FAILED", "Не подтверждено"], ["UNKNOWN", "Нет свежих данных"], ["STOPPED", "Нет свежих данных"], ["MAINTENANCE", "Нет свежих данных"]]) {
    const value = fixture(); value.nodes[0].observations[0] = { ...metric, key: "etcd_majority", state };
    const topology = parseTopology(value)!;
    assert.equal(quorumStatus(topology, Date.parse(at)), expected);
    assert.equal(quorumStatus(topology, Date.parse(at) + 120001), "Нет свежих данных");
    assert.equal(quorumStatus(topology, Date.parse(at), true), "Нет свежих данных");
  }
  assert.equal(quorumStatus(null, Date.parse(at)), "Нет свежих данных");
});
