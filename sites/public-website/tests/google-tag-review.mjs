import assert from "node:assert/strict";

// Use the real generated HTML/CSP with fixture Google endpoints, never real metrics.
export async function reviewGoogleTag(browser, origin) {
  const context = await browser.newContext();
  try {
    let downloads = 0;
    let measurements = 0;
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
    assert.equal(downloads, 1);
    assert.equal(measurements, 1);
    assert.deepEqual(violations, []);
    await page.goto(origin);
    await page.waitForLoadState("networkidle");
    assert.equal(
      await page.evaluate(() => typeof window.dataLayer),
      "undefined",
    );
    assert.equal(downloads, 1);
    assert.equal(measurements, 1);
    console.log(
      "Google tag: production initialization, CSP and preview isolation passed",
    );
  } finally {
    await context.close();
  }
}
