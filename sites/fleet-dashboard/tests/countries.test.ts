import { test } from "node:test";
import assert from "node:assert/strict";
import { countrySeries, validateCountries } from "../src/countries.ts";

test("highlighting a small country preserves daily totals and separates missing data",()=>{
  const counts = { RU:8,DE:7,FR:6,GB:5,IT:4,ES:3,US:2,ZZ:1,LEGACY:4 };
  const top = countrySeries([counts,{}]);
  assert.deepEqual(top.totals,[40,0]);
  assert.deepEqual(top.series.find(s=>s.code==="OTHER")?.values,[2,0]);
  const selected = countrySeries([counts],"US");
  assert.deepEqual(selected.series.map(s=>s.values[0]),[2,33,1,4]);
});
test("reject non-country keys, negative counts and inconsistent plans",()=>{
  const point = {date:"2026-12-15",connections:{RU:2},registrations:{}};
  const data = {plan:"FREE",points:[point]};
  validateCountries(data,"FREE",point.date);
  assert.throws(()=>validateCountries(data,"ALL",point.date));
  for (const connections of [{RU:-1},{"1.1.1.1":1}]) {
    assert.throws(()=>validateCountries({...data,points:[{...point,connections}]},"FREE",point.date));
  }
});
