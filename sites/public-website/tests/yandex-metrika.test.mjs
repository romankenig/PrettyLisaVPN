import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { pages } from "../src/pages.mjs";
import { languages, routeFor } from "../src/structure.mjs";
import { websiteCsp } from "../src/content-security-policy.mjs";

const source = await readFile(
  new URL("../src/yandex-metrika.js", import.meta.url),
  "utf8",
);
function fixture(pathname = "/", hostname = "prettylisavpn.com") {
  const location = {
    hostname,
    pathname,
    href: `https://${hostname}${pathname}`,
  };
  const scripts = [];
  const existing = {
    src: "/assets/google-tag.js",
    parentNode: {
      insertBefore(script) {
        scripts.push(script);
      },
    },
  };
  scripts.push(existing);
  const dataLayer = [{ fixture: "existing GTM data" }];
  return {
    window: { location, dataLayer },
    location,
    document: {
      scripts,
      referrer: "https://example.org/",
      createElement: () => ({}),
      getElementsByTagName: () => [existing],
    },
  };
}

test("Metrika preserves the supplied counter options and the shared Google data layer", () => {
  const context = fixture();
  const dataLayer = context.window.dataLayer;
  runInNewContext(source, context);
  assert.equal(context.document.scripts.length, 2);
  assert.equal(
    context.document.scripts[1].src,
    "https://mc.yandex.ru/metrika/tag.js?id=114764646",
  );
  assert.ok(context.document.scripts[1].async);
  assert.equal(context.window.dataLayer, dataLayer);
  const command = Array.from(context.window.ym.a[0]);
  assert.deepEqual(command.slice(0, 2), [114764646, "init"]);
  assert.deepEqual(JSON.parse(JSON.stringify(command[2])), {
    ssr: true,
    webvisor: true,
    clickmap: true,
    ecommerce: "dataLayer",
    referrer: "https://example.org/",
    url: "https://prettylisavpn.com/",
    accurateTrackBounce: true,
    trackLinks: true,
  });
  runInNewContext(source, context);
  assert.equal(
    context.document.scripts.length,
    2,
    "do not download the same tag twice",
  );
});

test("Metrika never initializes on test hosts or localized account/payment routes", () => {
  for (const hostname of [
    "localhost",
    "127.0.0.1",
    "test.prettylisavpn.com",
    "prettylisavpn.com.attacker.invalid",
  ]) {
    const context = fixture("/", hostname);
    runInNewContext(source, context);
    assert.equal(context.window.ym, undefined);
    assert.equal(context.document.scripts.length, 1);
  }
  for (const lang of languages) {
    for (const route of [
      "/account",
      "/account/",
      "/account/success/",
      "/account/failure/",
      "/account/unavailable/",
      "/payment/success",
    ]) {
      const context = fixture(routeFor(lang, route));
      runInNewContext(source, context);
      assert.equal(context.window.ym, undefined, context.location.pathname);
    }
  }
});

test("only public pages contain the counter and same-origin noscript fallback", () => {
  for (const [route, html] of pages()) {
    const expected = route.includes("/account/") ? 0 : 1;
    assert.equal(
      html.split('src="/assets/yandex-metrika.js"').length - 1,
      expected,
      route,
    );
    assert.equal(
      html.split('src="/assets/yandex-noscript.gif"').length - 1,
      expected,
      route,
    );
    assert.doesNotMatch(html, /style="position:absolute/);
  }
});

test("CSP supports the counter and Webvisor without permitting arbitrary scripts", () => {
  for (const directive of [
    "script-src",
    "img-src",
    "connect-src",
    "child-src",
    "frame-src",
  ]) {
    const value = websiteCsp
      .split("; ")
      .find((part) => part.startsWith(directive + " "));
    assert.ok(value.includes("https://mc.yandex.ru"), directive);
    assert.ok(value.includes("https://mc.webvisor.com"), directive);
  }
  assert.match(
    websiteCsp,
    /frame-ancestors 'self' https:\/\/metrika.yandex.ru /,
  );
  assert.doesNotMatch(websiteCsp, /unsafe-inline|unsafe-eval/);
});
