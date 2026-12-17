import test from "node:test";
import assert from "node:assert/strict";
import { matchNativeCard } from "../src/portal.mjs";

test("only the chosen campaign, index, amount and currency can start checkout", () => {
  const item = {package:1,total:99900,recurring:false};
  const campaign = {campaign:"a-b",packages:[{package:0,total:39900}, item]};
  assert.equal(matchNativeCard(campaign,"ab.1.99900.RUB","RUB"),item);
  for (const id of ["ab.0.99900.RUB","ab.1.99901.RUB","ab.1.99900.USD","ac.1.99900.RUB"])
    assert.equal(matchNativeCard(campaign,id,"RUB"),undefined);
  item.recurring = true;
  assert.equal(matchNativeCard(campaign,"ab.1.99900.RUB","RUB"),undefined);
  assert.equal(matchNativeCard(null,"ab.1.99900.RUB","RUB"),undefined);
});
