import { createRequire } from "node:module";
// Reuse the repository's locked browser-test dependency; no website runtime dependency.
const { chromium } = createRequire(
  new URL("../../../apps/chrome-extension/package.json", import.meta.url),
)("@playwright/test");
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { build } from "../scripts/build.mjs";
import { createPreviewServer } from "../scripts/preview.mjs";
import { portalCopy } from "../src/portal-copy.mjs";
import { reviewFreshCheckout } from "./fresh-checkout-review.mjs";
import { reviewTelegram } from "./telegram-review.mjs";
import { reviewGoogleTag } from "./google-tag-review.mjs";

// Real rendered website, simulated account/provider API. No merchant credentials or charges.
await build();
const server = createPreviewServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const output = "review/billing";
await mkdir(output, { recursive: true });
const account = "11111111-1111-4111-8111-111111111111";
const offer = "22222222-2222-4222-8222-222222222222";
const operationID = "33333333-3333-4333-8333-333333333333";
let authenticated = false,
  state = "FREE",
  status = "PENDING",
  operation = null;
let loseResponse = false;
let overviewAvailable = true;
let logoutAvailable = true;
let logoutRequests = 0;
let providerMode = "LIVE",
  offersAvailable = true;
const commands = [];
const errors = [];
let oneTime = false;
let holdRedirect = false;
let holdCancellation = false;
let replacementAction = null;
const oneTimeURL = `https://checkout.provider.example/opaque?transaction=${operationID}&mh=${account}`;
let checkoutContext = null, nativeCampaign = null;
const overview = () => ({
  commerce: nativeCampaign,
  account_id: account,
  email: "subscriber@example.test",
  checkout_context: checkoutContext,
  billing: {
    revision: "fixture-revision",
    provider_mode: providerMode,
    payment_operations_available: providerMode === "LIVE",
    plan:
      state === "PLATINUM" ? "PLATINUM" : state === "FREE" ? "FREE" : "PREMIUM",
    status:
      state === "FREE" ? "FREE" : state === "CANCELED" ? "CANCELED" : "ACTIVE",
    paid_until: state === "FREE" ? null : "2026-12-06T10:00:00Z",
    auto_renew: state === "ACTIVE" && !oneTime,
    current_price:
      state === "FREE" || state === "PLATINUM"
        ? null
        : { amount_minor: 19900, currency: "RUB" },
    payment_method:
      state === "ACTIVE" && !oneTime
        ? { kind: "SBP", label: "СБП · банковский счёт" }
        : null,
    next_charge_at: state === "ACTIVE" && !oneTime ? "2026-12-06T10:00:00Z" : null,
    next_charge_price:
      state === "ACTIVE" && !oneTime ? { amount_minor: 19900, currency: "RUB" } : null,
    new_contract_required: state !== "ACTIVE",
    replacement_action: replacementAction,
    pending_operation_id:
      operation && status === "PENDING" ? operation.id : null,
    payment_routes: [
      {
        id: "SBP",
        currencies: ["RUB"],
        recurring_currencies: oneTime ? [] : ["RUB"],
      },
    ],
    offers: !offersAvailable
      ? []
      : [
          {
            id: offer,
            prices: {
              RUB: { amount_minor: state === "FREE" || (state === "ACTIVE" && oneTime) ? 19900 : 29900 },
              USD: { amount_minor: 399 },
            },
          },
        ],
    actions:
      providerMode !== "LIVE"
        ? []
        : state === "ACTIVE"
          ? oneTime ? ["CANCEL", "RENEW"] : ["CANCEL"]
          : ["SUBSCRIBE"],
  },
});
try {
  await reviewGoogleTag(browser, origin);
  await reviewFreshCheckout(browser, origin);
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1000 },
    locale: "ru-RU",
  });
  page.on("pageerror", (error) => errors.push(error.message));
  let currentCountry = "DE";
  await page.route("https://ipinfo.io/json", (route) =>
    route.fulfill({ json: { country: currentCountry } }),
  );
  let catalogAvailable = true;
  await page.route("**/api/billing/catalog", (route) =>
    route.fulfill({
      status: catalogAvailable ? 200 : 503,
      json: {
        offers: [
          {
            id: offer,
            plan: "PREMIUM",
            period: "MONTH",
            prices: {
              RUB: { amount_minor: 12345, original_amount_minor: 15000 },
              USD: { amount_minor: 789, original_amount_minor: 999 },
            },
          },
        ],
      },
    }),
  );
  // Check both initial themes and live changes under the production-equivalent CSP.
  for (const initial of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: initial });
    await page.goto(origin + "/");
    assert.equal(await page.title(), "PrettyLisaVPN");
    for (const theme of [initial, initial === "light" ? "dark" : "light"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction(
        (expected) =>
          globalThis.document
            .querySelector('link[rel="icon"]')
            ?.getAttribute("href") === `/assets/favicon-${expected}.svg`,
        theme,
      );
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  for (const language of ["", "en", "de", "fr", "es", "zh"]) {
    for (const width of [320, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(origin + (language ? `/${language}/` : "/"));
      await reviewTelegram(page, output, language, width);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const signIn = page.locator(".header-login");
      assert.equal(await signIn.isVisible(), true);
      assert.equal(await signIn.getAttribute("href"), (language ? `/${language}` : "") + "/account/");
      assert.equal(await page.locator(".launch").count(), 0);
      assert.deepEqual(await page.locator(".platform-card strong").allTextContents(), ["Android", "Windows", "Chrome", "Android TV", "iOS", "macOS", "Linux"]);
      if (!language) assert.equal(await page.locator(".hero h1").innerText(), "ваш интернет,\nваши правила.");
      assert.match(await page.locator(".hero h1").innerText(), /[,，]\n/);
      if (!language && [390, 1280].includes(width)) {
        await page.screenshot({ path: `${output}/00-header-hero-${width}.png` });
      }
      await page.waitForFunction(() =>
        globalThis.document
          .querySelector('[data-price="RUB"]')
          ?.textContent.includes("123"),
      );
      assert.match(
        await page.locator('[data-reference-price="RUB"]').textContent(),
        /150/,
      );
      assert.equal(await page.locator('[data-price="RUB"]').isVisible(), !language);
      assert.equal(
        await page.locator('[data-free-currency="RUB"]').isVisible(),
        !language,
      );
      assert.equal(await page.locator(".document-button").count(), 4);
      assert.equal(await page.locator(".device-pair").count(), 2);
      assert.equal(
        await page
          .locator("figcaption, .eyebrow, [data-price-reference-note]")
          .count(),
        0,
      );
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
        true,
      );
      if (!language && width === 1280)
        for (const section of ["features", "download"])
          await page
            .locator(`#${section}`)
            .screenshot({ path: `${output}/00-${section}-desktop.png` });
      if (!language && width === 390)
        for (const section of ["features", "download"])
          await page
            .locator(`#${section}`)
            .screenshot({ path: `${output}/00-${section}-mobile.png` });
      if (!language && width === 1280)
        await page
          .locator("#pricing")
          .screenshot({ path: `${output}/00-pricing-desktop.png` });
      assert.equal(await page.locator('[data-price="USD"]').isVisible(), !!language);
      assert.equal(await page.locator('[data-buy]:visible').getAttribute('aria-disabled'), String(!!language));
      assert.equal(await page.locator('.currency-switch').count(), 0);
      assert.match(
        await page.locator('[data-price="USD"]').textContent(),
        /7[.,]89/,
      );
      if (!language && width === 390)
        await page
          .locator("#pricing")
          .screenshot({ path: `${output}/00-pricing-mobile.png` });
    }
  }
  catalogAvailable = false;
  await Promise.all([
    page.waitForResponse("**/api/billing/catalog"),
    page.goto(origin + "/"),
  ]);
  assert.match(
    await page.locator('[data-price="RUB"]').textContent(),
    /123[.,]45/,
  );
  assert.equal(await page.locator("[data-price-reference-note]").count(), 0);
  await page.evaluate(() => globalThis.localStorage.clear());
  await Promise.all([
    page.waitForResponse("**/api/billing/catalog"),
    page.reload(),
  ]);
  assert.match(await page.locator('[data-price="RUB"]').textContent(), /399/);
  assert.match(
    await page.locator('[data-reference-price="RUB"]').textContent(),
    /499/,
  );
  await page
    .locator("#pricing")
    .screenshot({ path: `${output}/00-pricing-offline.png` });
  await page.goto(origin + "/en/");
  assert.match(await page.locator('[data-price="USD"]').textContent(), /5/);
  assert.match(
    await page.locator('[data-reference-price="USD"]').textContent(),
    /7/,
  );
  catalogAvailable = true;
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.route("**/api/web/billing/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(
      "/api/web/billing",
      "",
    );
    const reply = (value, code = 200) =>
      route.fulfill({
        status: code,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    if (path === "/request-otp") return reply({ status: "accepted" }, 202);
    if (path === "/login" || path === "/exchange") {
      authenticated = true;
      return reply({ status: "authenticated", checkout_context: nativeCampaign ? checkoutContext : null });
    }
    if (!authenticated) return reply({ error: { code: "AUTH_INVALID" } }, 401);
    if (path === "/logout") {
      logoutRequests++;
      assert.equal(route.request().method(), "POST");
      assert.equal(route.request().headers()["x-prettylisa-web"], "1");
      if (!logoutAvailable) return reply({ error: { code: "UNAVAILABLE" } }, 503);
      authenticated = false;
      return reply({ status: "logged_out" });
    }
    if (path === "/overview")
      return overviewAvailable
        ? reply(overview())
        : reply({ error: { code: "BILLING_UNAVAILABLE" } }, 503);
    if (path === "/operations") {
      const command = route.request().postDataJSON();
      commands.push(command);
      assert.equal(command.currency, "RUB");
      assert.equal(command.amount_minor, undefined);
      assert.equal(command.user_id, undefined);
      operation = {
        id: operationID,
        status,
        redirect_url: holdRedirect
          ? null
          : oneTime
            ? oneTimeURL
            : "https://pay.platega.io/subscription/" + operationID,
      };
      if (command.action === "CANCEL") {
        state = holdCancellation ? "ACTIVE" : "CANCELED";
        status = holdCancellation ? "PENDING" : "SUCCEEDED";
        operation.status = status;
        operation.redirect_url = null;
      }
      if (loseResponse) {
        loseResponse = false;
        return route.abort("failed");
      }
      return reply(operation);
    }
    if (path === "/operations/" + operationID) {
      if (status === "SUCCEEDED" && state === "FREE") state = "ACTIVE";
      return reply({ ...operation, status });
    }
    return reply({ error: { code: "NOT_FOUND" } }, 404);
  });
  // Server-confirmed header state and real logout interaction in every locale.
  for (const language of ["", "en", "de", "fr", "es", "zh"]) {
    const prefix = language ? `/${language}` : "";
    const copy = portalCopy[language === "zh" ? "zh-CN" : language || "ru"];
    authenticated = false;
    await page.goto(origin + prefix + "/");
    await page.locator("a.header-login").click();
    await page.locator('input[type="email"]').waitFor();
    assert.equal(new URL(page.url()).pathname, prefix + "/account/");
    assert.equal(await page.locator(".header-login").textContent(), copy.signIn);
    for (const path of ["/", "/account/"]) {
      authenticated = true;
      await page.goto(origin + prefix + path);
      await page.locator("button.header-login").waitFor();
      assert.equal(await page.locator(".header-login").textContent(), copy.logout);
      logoutAvailable = false;
      const before = logoutRequests;
      await page.locator(".header-login").click();
      await page.locator(path === "/" ? "[data-header-session-error]" : "[data-portal] [role=alert]").waitFor();
      assert.equal(logoutRequests, before + 1);
      assert.equal(authenticated, true);
      assert.equal(await page.locator("button.header-login").isEnabled(), true);
      logoutAvailable = true;
      await page.locator(".header-login").click();
      await page.locator('input[type="email"]').waitFor();
      assert.equal(authenticated, false);
      assert.equal(await page.locator("a.header-login").textContent(), copy.signIn);
      assert.equal(new URL(page.url()).pathname, prefix + "/account/");
      assert.equal(commands.length, 0);
    }
  }
  authenticated = false;
  // Unavailable checkout stays on the offer: no dead-end page or payment POST.
  providerMode = "DISABLED";
  offersAvailable = false;
  catalogAvailable = false;
  await page.goto(origin + "/");
  await page.locator('.price-option[data-currency="RUB"] .button').click();
  await page.getByLabel("Электронная почта").fill("subscriber@example.test");
  await page.getByRole("button", { name: "получить код" }).click();
  await page.getByLabel("Код из письма").fill("123456");
  await page.getByRole("button", { name: "войти", exact: true }).click();
  await page.locator("[data-payment-unavailable]").waitFor();
  assert.equal(await page.locator("button.header-login").textContent(), portalCopy.ru.logout);
  assert.equal(new URL(page.url()).pathname, "/account/");
  assert.equal(new URL(page.url()).searchParams.get("currency"), "RUB");
  assert.equal(
    await page
      .getByRole("button", { name: "оплатить", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(commands.length, 0);
  for (const language of ["", "en", "de", "fr", "es", "zh"]) {
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      const prefix = language ? `/${language}` : "";
      await page.goto(origin + prefix + "/account/unavailable/?currency=RUB");
      await page.locator("[data-payment-unavailable]").waitFor();
      assert.equal(new URL(page.url()).pathname, prefix + "/account/");
      assert.equal(
        await page.locator("[data-purchase-offer] > .button").isDisabled(),
        true,
      );
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
        true,
      );
    }
  }
  await page.goto(origin + "/account/success/?preview=1&currency=USD");
  await page.locator("[data-payment-unavailable]").waitFor();
  assert.equal(new URL(page.url()).pathname, "/account/");
  assert.equal(new URL(page.url()).searchParams.has("preview"), false);
  assert.equal(
    await page.locator(".portal-success-icon, .portal-preview-label").count(),
    0,
  );
  const privatePage = await browser.newPage();
  await privatePage.addInitScript(() => {
    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new Error("Storage unavailable");
      },
    });
  });
  let privateMutations = 0;
  await privatePage.route("**/api/web/billing/**", (route) => {
    if (route.request().method() === "POST") privateMutations++;
    return route.fulfill({ json: overview() });
  });
  await privatePage.goto(origin + "/account/");
  await privatePage.locator("[data-payment-unavailable]").waitFor();
  assert.equal(privateMutations, 0);
  await privatePage.close();
  offersAvailable = true;
  for (const [mode, currency] of [
    ["SANDBOX", "RUB"],
    ["LIVE", "USD"],
  ]) {
    providerMode = mode;
    await page.goto(origin + (currency === "USD" ? "/en" : "") + "/account/?currency=" + currency);
    await page.locator("[data-payment-unavailable]").waitFor();
    assert.equal(
      await page.locator("[data-purchase-offer] > .button").isDisabled(),
      true,
    );
    assert.equal(commands.length, 0);
  }
  await page.evaluate(() => localStorage.setItem("prettylisa.initial-country", "RU"));
  currentCountry = "RU";
  // Single Pay action opens the provider in the SAME tab; consent is on the offer.
  providerMode = "LIVE";
  let providerVisits = 0;
  const checkoutURL = "https://pay.platega.io/subscription/" + operationID;
  await page.route(
    /^https:\/\/(pay\.platega\.io|checkout\.provider\.example)\//,
    (route) => {
      providerVisits++;
      return route.fulfill({
        contentType: "text/html",
        body: "<h1>Provider checkout fixture</h1>",
      });
    },
  );
  for (const language of ["", "en", "de", "fr", "es", "zh"]) {
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(origin + (language ? `/${language}` : "") + "/account/");
      await page.getByRole("checkbox").waitFor();
      assert.equal(
        await page.locator("[data-purchase-offer] > .button").isDisabled(),
        true,
      );
      await page.getByRole("checkbox").check();
      assert.equal(
        await page.locator("[data-purchase-offer] > .button").isEnabled(),
        true,
      );
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
        true,
      );
      if (!language && [390, 1280].includes(width))
        await page.screenshot({
          path: `${output}/direct-checkout-${width}.png`,
          fullPage: true,
        });
    }
  }
  await page.goto(origin + "/account/");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "оплатить", exact: true }).click();
  await page.waitForURL(checkoutURL);
  assert.equal(commands.length, 1);
  assert.equal(providerVisits, 1);
  assert.equal(
    page.context().pages().length,
    1,
    "checkout must not require a popup",
  );
  await page.goBack();
  await page.getByRole("button", { name: "проверить оплату" }).waitFor();
  assert.equal(providerVisits, 1, "Back must not cause a redirect loop");
  assert.equal(
    await page.getByRole("link", { name: portalCopy.ru.openBank }).count(),
    0,
  );
  status = "SUCCEEDED";
  await page.getByRole("button", { name: "проверить оплату" }).click();
  await page.getByRole("heading", { name: "всё получилось" }).waitFor();
  await page.getByRole("button", { name: "управлять подпиской" }).click();
  await page.getByText(portalCopy.ru.sbpAccount, { exact: true }).waitFor();
  assert.equal(
    await page.locator("[data-purchase-offer]").count(),
    0,
    "active contract keeps its fixed price",
  );
  holdCancellation = true;
  await page
    .getByRole("button", { name: portalCopy.ru.cancelSubscription, exact: true })
    .click();
  await page
    .getByRole("button", {
      name: portalCopy.ru.cancelSubscription,
      exact: true,
    })
    .click();
  await page
    .getByRole("heading", { name: portalCopy.ru.pending, exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("heading", { name: portalCopy.ru.preparing, exact: true })
      .count(),
    0,
  );
  state = "CANCELED";
  status = "SUCCEEDED";
  holdCancellation = false;
  await page
    .getByRole("button", { name: portalCopy.ru.check, exact: true })
    .click();
  await page.getByRole("heading", { name: "всё получилось" }).waitFor();
  await page.getByRole("button", { name: "управлять подпиской" }).click();
  await page.getByText("автопродление отключено.", { exact: false }).waitFor();
  assert.match(await page.locator(".portal-price strong").textContent(), /299/);
  // Return navigation is not payment proof. Recover without a browser journal.
  const beforeReturns = commands.length;
  const visitsBeforeReturns = providerVisits;
  await page.evaluate(() => localStorage.clear());
  for (const language of ["", "en", "de", "fr", "es", "zh"]) {
    const prefix = language ? `/${language}` : "";
    const copy = portalCopy[language === "zh" ? "zh-CN" : language || "ru"];
    await page.setViewportSize({ width: language ? 1280 : 390, height: 844 });
    for (const outcome of ["FAILED", "CANCELED", "SUCCEEDED", "PENDING"]) {
      state = "FREE";
      status = outcome;
      operation = { id: operationID, status, redirect_url: checkoutURL };
      const path = outcome === "SUCCEEDED" ? "failure" : "success";
      await page.goto(
        `${origin}${prefix}/account/${path}/?operation=${operationID}`,
      );
      const heading =
        outcome === "PENDING"
          ? copy.pending
          : outcome === "SUCCEEDED"
            ? copy.success
            : copy.failure;
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      assert.equal(
        new URL(page.url()).searchParams.get("operation"),
        operationID,
      );
      if (outcome !== "PENDING") {
        assert.equal(
          new URL(page.url()).pathname,
          `${prefix}/account/${outcome === "SUCCEEDED" ? "success" : "failure"}/`,
        );
        await page.reload();
        await page
          .getByRole("heading", { name: heading, exact: true })
          .waitFor();
        if (!language && outcome === "FAILED")
          await page.screenshot({
            path: `${output}/return-failure-mobile.png`,
            fullPage: true,
          });
        await page
          .getByRole("button", {
            name: outcome === "SUCCEEDED" ? copy.manage : copy.retry,
            exact: true,
          })
          .click();
        assert.equal(new URL(page.url()).pathname, `${prefix}/account/`);
      }
    }
  }
  assert.equal(
    providerVisits,
    visitsBeforeReturns,
    "returns cannot trigger redirect loops",
  );
  assert.equal(
    commands.length,
    beforeReturns,
    "returns and refresh must never create charges",
  );
  const storageDeniedReturn = await browser.newPage();
  storageDeniedReturn.on("pageerror", (error) => errors.push(error.message));
  await storageDeniedReturn.addInitScript(() => {
    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new Error("Storage unavailable");
      },
    });
  });
  await storageDeniedReturn.route("**/api/web/billing/**", (route) => {
    assert.equal(route.request().method(), "GET");
    return route.fulfill({
      json: route.request().url().endsWith("/overview")
        ? overview()
        : { id: operationID, status: "FAILED", redirect_url: null },
    });
  });
  await storageDeniedReturn.goto(
    `${origin}/account/failure/?operation=${operationID}`,
  );
  await storageDeniedReturn
    .getByRole("heading", { name: portalCopy.ru.failure, exact: true })
    .waitFor();
  await storageDeniedReturn.close();
  authenticated = false;
  state = "FREE";
  status = "FAILED";
  await page.goto(`${origin}/account/failure/?operation=${operationID}`);
  await page.getByLabel("Электронная почта").fill("subscriber@example.test");
  await page.getByRole("button", { name: "получить код" }).click();
  await page.getByLabel("Код из письма").fill("123456");
  await page.getByRole("button", { name: "войти", exact: true }).click();
  await page
    .getByRole("heading", { name: portalCopy.ru.failure, exact: true })
    .waitFor();
  assert.equal(commands.length, beforeReturns);
  await page
    .getByRole("button", { name: portalCopy.ru.retry, exact: true })
    .click();
  // A lost POST response retries the identical command, never a new payment UUID.
  state = "FREE";
  status = "PENDING";
  operation = null;
  await page.goto(origin + "/account/");
  await page.getByRole("checkbox").check();
  loseResponse = true;
  await page.getByRole("button", { name: "оплатить", exact: true }).click();
  await page.getByRole("alert").waitFor();
  const afterLostResponse = commands.length;
  await page.reload();
  await page.waitForURL(checkoutURL);
  assert.equal(commands.length, afterLostResponse + 1);
  assert.deepEqual(commands.at(-1), commands.at(-2));
  await page.goto(origin + "/account/unavailable/");
  await page.getByRole("button", { name: "проверить оплату" }).waitFor();
  assert.equal(await page.locator("[data-payment-unavailable]").count(), 0);
  status = "FAILED";
  await page.getByRole("button", { name: "проверить оплату" }).click();
  await page.getByRole("heading", { name: "оплата не завершена" }).waitFor();
  await page.getByRole("button", { name: "попробовать снова" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "оплатить", exact: true }).click();
  await page.getByRole("heading", { name: "оплата не завершена" }).waitFor();
  await page.getByRole("button", { name: "попробовать снова" }).click();
  // An unknown operation without a URL must never fabricate one or make a new charge.
  status = "PENDING";
  operation = { id: operationID, status, redirect_url: null };
  const beforeUnknown = commands.length;
  await page.reload();
  await page.getByRole("button", { name: "проверить оплату" }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: portalCopy.ru.openBank }).count(),
    0,
  );
  await page.getByRole("button", { name: "проверить оплату" }).click();
  assert.equal(commands.length, beforeUnknown);
  operation = null;
  overviewAvailable = false;
  await page.reload();
  await page.locator("[data-reference-prices]").waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "оплатить", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(commands.length, beforeUnknown);
  overviewAvailable = true;
  await page.getByRole("button", { name: "обновить", exact: true }).click();
  await page.getByRole("checkbox").waitFor();
  // Monthly checkout opens the provider once a recovered link is ready.
  oneTime = true;
  holdRedirect = true;
  checkoutContext = { language: "ru", initial_country: "DE" };
  state = "FREE";
  status = "PENDING";
  operation = null;
  await page.evaluate(() => localStorage.clear());
  await page.goto(origin + "/account/");
  await page.locator("[data-purchase-offer] > .button:enabled").waitFor();
  assert.equal(await page.locator(".portal-price-note").count(), 0);
  assert.equal(await page.getByRole("checkbox").count(), 0);
  assert.equal(
    await page
      .getByRole("button", { name: "оплатить", exact: true })
      .isEnabled(),
    true,
  );
  await page.screenshot({
    path: `${output}/one-time-russian.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "оплатить", exact: true }).click();
  await page
    .getByRole("heading", { name: portalCopy.ru.preparing, exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("heading", { name: portalCopy.ru.pending, exact: true })
      .count(),
    0,
  );
  const purchaseCount = commands.length;
  await page.screenshot({
    path: `${output}/preparing-payment.png`,
    fullPage: true,
  });
  operation.redirect_url = oneTimeURL;
  holdRedirect = false;
  await page
    .getByRole("button", { name: portalCopy.ru.check, exact: true })
    .click();
  await page.waitForURL(oneTimeURL);
  assert.equal(commands.length, purchaseCount);
  assert.deepEqual(commands.at(-1).checkout_context, { language: "ru", initial_country: null });
  const visitsAfterCheckout = providerVisits;
  await page.goto(`${origin}/account/success/?operation=${operationID}`);
  await page
    .getByRole("heading", { name: portalCopy.ru.pending, exact: true })
    .waitFor();
  assert.equal(providerVisits, visitsAfterCheckout);
  status = "SUCCEEDED";
  await page
    .getByRole("button", { name: portalCopy.ru.check, exact: true })
    .click();
  await page
    .getByRole("heading", { name: portalCopy.ru.success, exact: true })
    .waitFor();
  state = "FREE";
  status = "PENDING";
  operation = null;
  // A stale app session and browser storage must not override a changed IP.
  checkoutContext = { language: "en", initial_country: "RU" };
  currentCountry = "DE";
  await page.evaluate(() => {
    localStorage.setItem("prettylisa.initial-country", "RU");
    sessionStorage.setItem("prettylisa.entry-context", JSON.stringify({language: "ru", initial_country: "RU"}));
  });
  await page.goto(origin + "/en/account/");
  await page.locator("[data-payment-unavailable]").waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: portalCopy.en.pay, exact: true })
      .isDisabled(),
    true,
  );
  assert.match(await page.locator(".portal-price strong").textContent(), /\$/);
  checkoutContext = { language: "en", initial_country: "DE" };
  currentCountry = "RU";
  await page.reload();
  await page.locator("[data-purchase-offer] > .button:enabled").waitFor();
  assert.equal(await page.locator(".portal-price-note").count(), 0);
  assert.equal(
    await page
      .getByRole("button", { name: portalCopy.en.pay, exact: true })
      .isEnabled(),
    true,
  );
  await page.screenshot({
    path: `${output}/one-time-initial-russia.png`,
    fullPage: true,
  });

  // Paid access and cancellation share one summary in every language.
  state = "ACTIVE";
  operation = null;
  status = "PENDING";
  for (const [language, path] of Object.entries({ru: "", en: "en/", de: "de/", fr: "fr/", es: "es/", "zh-CN": "zh/"})) {
    checkoutContext = { language, initial_country: "RU" };
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/${path}account/`);
      const card = page.locator(".portal-plan");
      await card.getByRole("button", { name: portalCopy[language].renew, exact: true }).waitFor();
      assert.equal(await card.getByRole("button", { name: portalCopy[language].renew, exact: true }).isEnabled(), true);
      assert.equal(await card.locator(".portal-price").evaluate(el => getComputedStyle(el).color), "rgb(44, 1, 109)");
      assert.match(await card.textContent(), /2026/);
      assert.equal(await card.locator(".portal-days-left").count(), 1);
      assert.equal(await page.locator("[data-purchase-offer]").count(), 1);
      assert.equal(await card.locator("[data-purchase-offer]").count(), 1);
      const cancel = card.getByRole("button", { name: portalCopy[language].cancelSubscription, exact: true });
      assert.equal(await cancel.evaluate(el => el.classList.contains("portal-danger")), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (width === 390) await page.screenshot({ path: `${output}/subscription-active-${language}.png`, fullPage: true });
    }
  }
  checkoutContext = { language: "ru", initial_country: "RU" };
  const beforeCancel = commands.length;
  await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=cancel`);
  await page.getByText(portalCopy.ru.stopReminders, { exact: true }).waitFor();
  assert.equal(commands.length, beforeCancel, "opening the cancellation intent never mutates the subscription");
  await page.getByRole("button", { name: portalCopy.ru.cancelSubscription, exact: true }).click();
  await page.getByRole("heading", { name: portalCopy.ru.success, exact: true }).waitFor();
  assert.equal(commands.length, beforeCancel + 1);
  assert.equal(commands.at(-1).action, "CANCEL");
  await page.goto(`${origin}/account/`);
  await page.getByRole("button", { name: portalCopy.ru.buy, exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: portalCopy.ru.cancelSubscription, exact: true }).count(), 0);
  assert.match(await page.locator(".portal-plan").textContent(), /2026/);
  await page.screenshot({ path: `${output}/subscription-canceled-ru.png`, fullPage: true });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });

  // An authenticated native choice goes directly to the provider, including renewals.
  oneTime = true; holdRedirect = false; authenticated = true;
  nativeCampaign = {campaign:account,routes:["SBP"],packages:[
    {package:0,months:1,total:39900,code:"",recurring:false},
    {package:1,months:3,total:99900,code:"",recurring:false},
    {package:2,months:1,unit:"year",total:349900,code:"",recurring:false},
  ]};
  for (const item of nativeCampaign.packages) {
    state = item.package === 0 ? "FREE" : "ACTIVE"; status = "PENDING"; operation = null;
    checkoutContext = {language:"ru",initial_country:null,
      card:[account.replaceAll("-",""),item.package,item.total,"RUB"].join(".")};
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const before = commands.length;
    await page.goto(origin + "/account/#handoff=" + "a".repeat(43));
    await page.waitForURL(oneTimeURL);
    assert.equal(commands.length,before+1);
    assert.deepEqual(commands.at(-1).selection, {campaign:account,package:item.package,
      months:item.months,total:item.total,code:""});
  }
  nativeCampaign = null;
  // Android intent starts exactly one purchase and returns only after verified status.
  oneTime = true; holdRedirect = false; authenticated = true;
  checkoutContext = { language: "ru", initial_country: "RU" };
  for (const plan of ["FREE", "ACTIVE"]) {
    state = plan; status = "PENDING"; operation = null;
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const before = commands.length;
    await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=pay&client=android`);
    await page.waitForURL(oneTimeURL);
    assert.equal(commands.length, before + 1);
    assert.equal(commands.at(-1).action, plan === "FREE" ? "SUBSCRIBE" : "RENEW");
    await page.goto(`${origin}/account/success/?operation=${operationID}`);
    await page.getByRole("heading", { name: portalCopy.ru.pending, exact: true }).waitFor();
    assert.equal(await page.locator("[data-return-app]").count(), 1);
    status = "SUCCEEDED";
    await page.getByRole("button", { name: portalCopy.ru.check, exact: true }).click();
    await page.locator("[data-return-app]").waitFor();
    assert.equal(await page.locator("[data-return-app]").getAttribute("href"),
      "intent://billing/return#Intent;scheme=prettylisavpn;package=com.prettylisavpn.android;end");
    assert.equal(commands.length, before + 1);
    await page.screenshot({ path: `${output}/android-payment-success-${plan}.png`, fullPage: true });
  }
  // Chrome buy/renew reaches the provider without a second website click or Android intent.
  for (const plan of ["FREE", "ACTIVE"]) {
    state = plan; status = "PENDING"; operation = null;
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const before = commands.length;
    await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=pay&client=chrome`);
    await page.waitForURL(oneTimeURL);
    assert.equal(commands.length, before + 1);
    assert.equal(commands.at(-1).action, plan === "FREE" ? "SUBSCRIBE" : "RENEW");
    await page.goto(`${origin}/account/success/?operation=${operationID}`);
    await page.getByRole("heading", { name: portalCopy.ru.pending, exact: true }).waitFor();
    assert.equal(await page.locator("[data-return-app]").count(), 0);
    await page.reload();
    await page.getByRole("heading", { name: portalCopy.ru.pending, exact: true }).waitFor();
    assert.equal(commands.length, before + 1);
  }
  // Explicit Android retry replaces a known pending transaction, while check/reload does not.
  state = "ACTIVE"; status = "PENDING"; replacementAction = "RENEW";
  operation = { id: operationID, status, redirect_url: oneTimeURL };
  await page.evaluate(id => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("prettylisa.billing." + "11111111-1111-4111-8111-111111111111",
      JSON.stringify({ operation_id: id, redirected: true }));
  }, operationID);
  const beforeReplacement = commands.length;
  await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=pay&client=android`);
  await page.waitForURL(oneTimeURL);
  assert.equal(commands.length, beforeReplacement + 1);
  assert.equal(commands.at(-1).replace_operation_id, operationID);
  assert.notEqual(commands.at(-1).request_id, commands.at(-2).request_id);
  await page.goto(`${origin}/account/`);
  await page.getByRole("button", { name: portalCopy.ru.renew, exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: portalCopy.ru.renew, exact: true }).waitFor();
  assert.equal(commands.length, beforeReplacement + 1);
  const visitsBeforeCheck = providerVisits;
  await page.evaluate(() => {
    localStorage.clear(); sessionStorage.clear();
    sessionStorage.setItem("prettylisa.android-entry", JSON.stringify({ at: Date.now() }));
  });
  await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&client=android`);
  await page.getByRole("heading", { name: portalCopy.ru.pending, exact: true }).waitFor();
  assert.equal(await page.locator("[data-return-app]").count(), 1);
  assert.equal(commands.length, beforeReplacement + 1);
  assert.equal(providerVisits, visitsBeforeCheck);
  replacementAction = null;
  // A new Buy intent discards a terminal journal instead of showing the old failure first.
  status = "FAILED"; operation = null; state = "FREE";
  const beforeFresh = commands.length;
  await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=pay&client=android`);
  await page.getByRole("heading", { name: portalCopy.ru.failure, exact: true }).waitFor();
  assert.equal(commands.length, beforeFresh + 1);
  assert.equal(commands.at(-1).replace_operation_id, undefined);
  state = "FREE"; status = "PENDING"; operation = null; holdRedirect = true;
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.clock.install();
  const beforeTimeout = commands.length;
  await page.goto(`${origin}/account/#handoff=${"a".repeat(43)}&action=pay&client=android`);
  await page.getByRole("heading", { name: portalCopy.ru.preparing, exact: true }).waitFor();
  await page.clock.fastForward(31000);
  await page.getByText(portalCopy.ru.checkoutLinkError, { exact: true }).waitFor();
  await page.locator("[data-return-app]").waitFor();
  assert.equal(commands.length, beforeTimeout + 1);
  await page.screenshot({ path: `${output}/android-payment-link-timeout.png`, fullPage: true });
  await page.reload();
  await page.getByRole("button", { name: portalCopy.ru.check, exact: true }).waitFor();
  assert.equal(commands.length, beforeTimeout + 1, "refresh resumes the existing operation");
  // Failed status requests must not leave Android checkout polling forever.
  const operationPattern = "**/api/web/billing/operations/" + operationID;
  await page.route(operationPattern, route => route.abort("failed"));
  await page.getByRole("button", { name: portalCopy.ru.check, exact: true }).click();
  await page.getByRole("heading", { name: portalCopy.ru.failure, exact: true }).waitFor();
  await page.locator("[data-return-app]").waitFor();
  assert.equal(commands.length, beforeTimeout + 1);
  await page.unroute(operationPattern);
  await page.getByRole("button", { name: portalCopy.ru.check, exact: true }).click();
  await page.getByRole("heading", { name: portalCopy.ru.pending, exact: true }).waitFor();
  assert.equal(commands.length, beforeTimeout + 1, "network recovery reuses the same payment");
  await page.clock.resume();
  holdRedirect = false;
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });

  // Reminder token opens only this renewal; no OTP or account session is minted.
  authenticated = false;
  const renewalToken = "r".repeat(43);
  let renewalOperation = null;
  let renewalCalls = 0;
  let renewalRequest;
  await page.route("**/api/web/billing/renewals/**", (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.token, renewalToken);
    if (route.request().url().endsWith("/pay")) {
      if (!renewalOperation) {
        renewalRequest = body.request_id;
        renewalCalls++;
        renewalOperation = {
          id: operationID,
          status: "PENDING",
          redirect_url: null,
        };
      } else assert.equal(body.request_id, renewalRequest);
      return route.fulfill({ json: renewalOperation });
    }
    return route.fulfill({
      json: {
        amount_minor: 19900,
        currency: "RUB",
        paid_until: "2026-12-06T10:00:00Z",
        available: renewalOperation?.status !== "SUCCEEDED",
        operation: renewalOperation ? { ...renewalOperation, redirect_url: null } : null,
      },
    });
  });
  await page.goto(`${origin}/account/#renewal=${renewalToken}`);
  await page
    .getByRole("heading", { name: portalCopy.ru.monthAccess, exact: true })
    .waitFor();
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.getByRole("textbox").count(), 0);
  await page.screenshot({
    path: `${output}/one-time-renewal-email.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "оплатить", exact: true }).click();
  await page
    .getByRole("heading", { name: portalCopy.ru.preparing, exact: true })
    .waitFor();
  renewalOperation.redirect_url = oneTimeURL;
  await page
    .getByRole("button", { name: portalCopy.ru.check, exact: true })
    .click();
  await page.waitForURL(oneTimeURL);
  await page.goto(`${origin}/account/success/?operation=${operationID}`);
  await page
    .getByRole("heading", { name: portalCopy.ru.pending, exact: true })
    .waitFor();
  renewalOperation.status = "SUCCEEDED";
  renewalOperation.redirect_url = null;
  await page
    .getByRole("button", { name: portalCopy.ru.check, exact: true })
    .click();
  await page
    .getByRole("heading", { name: portalCopy.ru.success, exact: true })
    .waitFor();
  assert.equal(renewalCalls, 1);
  assert.equal(authenticated, false);
  // Chrome uses the owner-approved store listing, never a publisher file URL.
  await page.route("**/downloads/index.json", (route) =>
    route.fulfill({
      json: {
        schema: 1,
        clients: {
          chrome: {
            version: "0.3.0",
            bytes: 300000,
            sha256: "a".repeat(64),
            url: "https://untrusted.invalid/download",
          },
        },
      },
    }),
  );
  for (const locale of ["ru", "en", "de", "fr", "es", "zh"]) {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        origin + (locale === "ru" ? "" : `/${locale}`) + "/download/chrome/",
      );
      assert.equal(await page.locator("[data-release]").count(), 0);
      assert.equal(await page.locator("a[download]").count(), 0);
      assert.equal(await page.locator(".download-card button:disabled").count(), 0);
      assert.equal(
        await page.locator(".chrome-store-card a.button").getAttribute("href"),
        `https://chromewebstore.google.com/detail/prettylisavpn/amejodlldbgjokgmhabbecdmmmhnjchm?hl=${locale}`,
      );
      assert.equal(await page.locator(".chrome-store-card p").count(), 0);
      assert.equal(await page.locator(".download-help").count(), 0);
      const card = await page.locator(".chrome-store-card").boundingBox();
      const heading = await page.locator(".download-heading").boundingBox();
      const emblem = await page.locator(".store-emblem").boundingBox();
      const titles = await page.locator(".store-titles").boundingBox();
      const install = await page.locator(".chrome-store-card a.button").boundingBox();
      assert.ok(Math.abs(card.x + card.width / 2 - heading.x - heading.width / 2) < 2);
      assert.ok(titles.x >= emblem.x + emblem.width);
      assert.ok(install.y >= Math.max(emblem.y + emblem.height, titles.y + titles.height));
      assert.equal(await page.locator(".setup li").count(), 0);
      assert.ok(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.document.documentElement.clientWidth,
        ),
        `Chrome download ${locale} at ${width}px must not overflow`,
      );
      await page.screenshot({
        path: `${output}/chrome-download-${locale}-${width}.png`,
        fullPage: true,
      });
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "Billing portal: OTP, consent, lost-response recovery, verified success, cancellation, fixed price, failure/retry and mobile layout passed.",
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
