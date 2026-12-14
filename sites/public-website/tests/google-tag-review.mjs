import assert from "node:assert/strict";

// Use the real generated HTML/CSP with fixture Google endpoints, never real metrics.
export async function reviewGoogleTag(browser, origin) {
  const context = await browser.newContext();
  try {
    let adsLoads = 0;
    let adsRequests = 0;
    await context.route("https://www.googletagmanager.com/gtag/js?id=AW-986263541", (route) => {
      adsLoads++;
      return route.fulfill({
        contentType: "text/javascript",
        body: `if (window.dataLayer.some(entry => entry[0] === "config" && entry[1] === "AW-986263541"))
          fetch("https://googleads.g.doubleclick.net/fixture", {mode: "no-cors"});`,
      });
    });
    await context.route("https://googleads.g.doubleclick.net/fixture", (route) => {
      adsRequests++;
      return route.fulfill({ status: 204 });
    });
    let downloads = 0;
    let measurements = 0;
    let yandexDownloads = 0;
    let yandexMeasurements = 0;
    await context.route(
      "https://mc.yandex.ru/metrika/tag.js?id=114764646",
      (route) => {
        yandexDownloads++;
        return route.fulfill({
          contentType: "text/javascript",
          body: `
        window.yandexFixture = Array.from(window.ym.a[0]);
        fetch("https://mc.yandex.ru/watch/114764646", {method: "POST", mode: "no-cors", body: "fixture"});`,
        });
      },
    );
    await context.route("https://mc.yandex.ru/watch/114764646", (route) => {
      yandexMeasurements++;
      return route.fulfill({ status: 204 });
    });
    const violations = [];
    await context.addInitScript(() => {
      window.addEventListener("securitypolicyviolation", (event) =>
        console.error(`CSP violation: ${event.blockedURI}`),
      );
    });
    await context.route("https://prettylisavpn.com/**", async (route) => {
      const url = new URL(route.request().url());
      const response = await fetch(origin + url.pathname + url.search);
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    await context.route(
      "https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D",
      (route) => {
        downloads++;
        return route.fulfill({
          contentType: "text/javascript",
          body: `window.googleTagFixture = window.dataLayer[0][0];
          fetch("https://region1.google-analytics.com/g/collect", {method: "POST", mode: "no-cors", body: "fixture"});`,
        });
      },
    );
    await context.route(
      "https://region1.google-analytics.com/g/collect",
      (route) => {
        measurements++;
        return route.fulfill({ status: 204 });
      },
    );
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.text().startsWith("CSP violation:"))
        violations.push(message.text());
    });
    await page.goto("https://prettylisavpn.com/");
    await page.waitForFunction(() => window.googleTagFixture === "js");
    await page.waitForLoadState("networkidle");
    assert.equal(yandexDownloads, 1);
    assert.equal(yandexMeasurements, 1);
    const yandex = await page.evaluate(() => window.yandexFixture);
    assert.deepEqual(yandex.slice(0, 2), [114764646, "init"]);
    assert.equal(yandex[2].webvisor, true);
    assert.equal(yandex[2].ecommerce, "dataLayer");
    assert.equal(adsLoads, 1);
    assert.equal(adsRequests, 1);
    assert.equal(downloads, 1);
    assert.equal(measurements, 1);
    assert.deepEqual(violations, []);
    await page.goto(origin);
    await page.waitForLoadState("networkidle");
    assert.equal(
      await page.evaluate(() => typeof window.dataLayer),
      "undefined",
    );
    assert.equal(adsLoads, 1);
    assert.equal(adsRequests, 1);
    assert.equal(downloads, 1);
    assert.equal(measurements, 1);
    assert.equal(yandexDownloads, 1);
    assert.equal(yandexMeasurements, 1);
    assert.equal(await page.evaluate(() => typeof window.ym), "undefined");
    await page.goto("https://prettylisavpn.com/en/account/");
    await page.waitForLoadState("networkidle");
    assert.equal(await page.evaluate(() => typeof window.ym), "undefined");
    assert.equal(yandexDownloads, 1);
    console.log(
      "Google and Yandex tags: initialization, CSP, preview/account isolation passed",
    );
  } finally {
    await context.close();
  }
}
