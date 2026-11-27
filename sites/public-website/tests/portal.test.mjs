import test from "node:test";
import assert from "node:assert/strict";
import { providerURL } from "../src/portal.mjs";
import { pages } from "../src/pages.mjs";
import { portalCopy } from "../src/portal-copy.mjs";

test("all six portal languages include recurring consent, cancellation and recovery", () => {
  const keys = Object.keys(portalCopy.en).sort();
  for (const lang of ["ru", "en", "de", "fr", "es", "zh-CN"]) {
    assert.deepEqual(Object.keys(portalCopy[lang]).sort(), keys);
    assert.ok(
      Object.values(portalCopy[lang]).every(
        (value) => typeof value === "string" && value.length > 0,
      ),
    );
  }
});

test("authenticated API checkout URLs remain opaque and HTTPS", () => {
  for (const value of [
    "https://checkout.provider.example/pay/%2f?z=1&a=two%20words",
    "https://platigate.net/?id=abc&mh=merchant",
    "https://pay.platega.io?token=opaque",
  ]) assert.equal(providerURL(value), value);
  for (const value of [
    "http://checkout.provider.example/pay", "javascript:alert(1)",
    "https://secret@checkout.provider.example/pay", "https://checkout.provider.example:444/pay",
    "https://checkout.provider.example/pay#token", "https:///checkout.provider.example/pay",
    "https://checkout.provider.example/\nsecret", " https://checkout.provider.example/",
    "https://checkout.provider.example/\\other", "/relative", null, 42,
  ]) assert.throws(() => providerURL(value));
});

test("return pages load the authenticated portal rather than assert payment success", () => {
  for (const path of [
    "/account/",
    "/account/unavailable/",
    "/account/success/",
    "/account/failure/",
  ]) {
    const html = pages().get(path);
    assert.ok(html.includes("data-portal"));
    assert.ok(!html.includes("status=CONFIRMED"));
    assert.ok(!html.includes("card_number"));
  }
});


test("payment buttons never name the external provider", () => {
  for (const copy of Object.values(portalCopy))
    for (const key of ["pay", "buy", "renew", "openBank", "returnAppButton"])
      assert.doesNotMatch(copy[key], /platega/i);
});
