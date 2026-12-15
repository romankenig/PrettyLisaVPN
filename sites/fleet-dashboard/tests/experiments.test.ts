import test from "node:test";
import assert from "node:assert/strict";
import { metrics, status, rub, type Experiment } from "../src/experiments.ts";
test("no conversion estimate before exposure, buyers and payment totals are distinct", () => {
  assert.equal(metrics().rate, "—");
  const m = metrics({
    day: "",
    variant: 0,
    seen: 20,
    started: 8,
    buyers: 5,
    payments: 10,
    revenue: 100000,
    discount: 0,
    uses: 0,
  });
  assert.equal(m.rate, "25.00%");
  assert.equal(m.average, rub(10000));
  assert.equal(m.perUser, rub(5000));
});
test("draft stays inactive until explicit publication, end is exclusive", () => {
  const i = {
    document: { starts: "2026-01-01", ends: "2026-01-02" },
  } as Experiment;
  assert.equal(status(i), "Черновик");
  i.published = "2026-01-01";
  assert.equal(status(i, Date.parse("2026-01-02")), "Завершён");
});
