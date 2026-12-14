import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { pages } from "../src/pages.mjs";
import { headers } from "../scripts/preview.mjs";

const source = await readFile(
  new URL("../src/google-tag.js", import.meta.url),
  "utf8",
);

test("Google tag initializes the existing queue before its asynchronous download", () => {
  const previous = { event: "existing" };
  const window = {
    location: new URL("https://prettylisavpn.com/en/?private=hidden#test"),
    dataLayer: [previous],
  };
  const scripts = [];
  const document = {
    createElement(name) {
      assert.equal(name, "script");
      return {};
    },
    head: {
      appendChild(script) {
        assert.equal(window.dataLayer.length, 4);
        assert.equal(window.dataLayer[1][0], "js");
        assert.equal(
          Object.prototype.toString.call(window.dataLayer[1][1]),
          "[object Date]",
        );
        scripts.push(script);
      },
    },
  };
  runInNewContext(source, { window, document });
  assert.equal(window.dataLayer[0], previous);
  assert.equal(scripts.length, 2);
  const config = Array.from(window.dataLayer[2]);
  assert.deepEqual(config.slice(0, 2), ["config", "AW-986263541"]);
  assert.equal(config[2].page_location, "https://prettylisavpn.com/en/");
  assert.equal(config[2].page_referrer, "");
  assert.equal(config[2].allow_ad_personalization_signals, false);
  assert.equal(scripts[0].src, "https://www.googletagmanager.com/gtag/js?id=AW-986263541");
  assert.equal(scripts[1].async, true);
  assert.equal(scripts[0].async, true);
  assert.equal(
    scripts[1].src,
    "https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D",
  );
  const conversion = Array.from(window.dataLayer[3]);
  assert.deepEqual(conversion.slice(0, 2), ["event", "conversion"]);
  assert.deepEqual({ ...conversion[2] }, {
    send_to: "AW-986263541/aWRJCKzBv8sdEPXfpNYD",
    value: 1,
    currency: "USD",
  });
  assert.equal(JSON.stringify(window.dataLayer).includes("hidden"), false);
  window.gtag("event", "fixture");
  assert.deepEqual(Array.from(window.dataLayer[4]), ["event", "fixture"]);
});

test("Ads stays off account and payment pages in every locale", () => {
  for (const pathname of ["/account/", "/en/account", "/de/payment/success", "/payment/failure"]) {
    const window = { location: new URL(pathname, "https://prettylisavpn.com") };
    const scripts = [];
    const document = { createElement: () => ({}), head: { appendChild: (s) => scripts.push(s.src) } };
    runInNewContext(source, { window, document });
    assert.deepEqual(scripts, ["https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D"]);
    assert.equal(window.dataLayer.length, 1);
  }
});

test("local, testing and lookalike hosts never initialize production analytics", () => {
  for (const hostname of [
    "localhost",
    "127.0.0.1",
    "test.prettylisavpn.com",
    "prettylisavpn.com.attacker.invalid",
  ]) {
    const window = { location: { hostname } };
    runInNewContext(source, { window });
    assert.equal(window.dataLayer, undefined, hostname);
    assert.equal(window.gtag, undefined, hostname);
  }
});

test("all localized pages load the Google initializer once in the shared head", () => {
  for (const [route, html] of pages()) {
    const script = '<script src="/assets/google-tag.js"></script>';
    assert.equal(html.split(script).length - 1, 1, route);
    assert.ok(html.indexOf(script) < html.indexOf("</head>"), route);
  }
});

test("production and preview CSP agree and allow Google Analytics without unsafe script execution", async () => {
  const caddy = await readFile(
    new URL("../../../infra/deployment/Caddyfile", import.meta.url),
    "utf8",
  );
  const policy = headers["Content-Security-Policy"];
  assert.ok(caddy.includes(`Content-Security-Policy "${policy}"`));
  assert.match(
    policy,
    /script-src 'self' https:\/\/www\.googletagmanager\.com(?: |;)/,
  );
  assert.match(policy, /connect-src [^;]*https:\/\/\*\.google-analytics\.com/);
  assert.match(policy, /img-src [^;]*https:\/\/\*\.google-analytics\.com/);
  const directives = policy.split("; ");
  const scripts = directives.find((item) => item.startsWith("script-src "));
  const images = directives.find((item) => item.startsWith("img-src "));
  assert.ok(scripts.split(" ").includes("https://googleads.g.doubleclick.net/pagead/"));
  assert.ok(!scripts.split(" ").includes("https://googleads.g.doubleclick.net"));
  for (const region of ["ru", "de", "fr", "es", "co.uk"]) {
    assert.ok(images.split(" ").includes("https://www.google." + region));
  }
  assert.doesNotMatch(
    policy,
    /unsafe-inline|unsafe-eval|https:\/\/\*\.doubleclick/,
  );
});
