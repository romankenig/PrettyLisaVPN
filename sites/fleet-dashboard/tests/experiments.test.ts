import test from "node:test";
import assert from "node:assert/strict";
import {
  parseEmails,
  emailError,
  emailScope,
  metrics,
  status,
  rub,
  type Experiment,
} from "../src/experiments.ts";
test("email restrictions stay explicit for empty, invalid and copied lists", () => {
  assert.equal(emailError(undefined), "");
  assert.equal(emailScope(null), "Без ограничения по email");
  assert.ok(emailError(parseEmails(" , ; ")));
  assert.ok(emailError(parseEmails("a@b.org, bad")));
  assert.ok(emailError(Array.from({ length: 101 }, (_, i) => i + "@b.org")));
  const emails = parseEmails(" Me@B.org, me@b.org;\nx+y@b.org");
  assert.deepEqual(emails, ["me@b.org", "x+y@b.org"]);
  assert.equal(emailError(emails), "");
  assert.equal(
    emailScope(structuredClone(emails)),
    "Только указанные email (2)",
  );
});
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
