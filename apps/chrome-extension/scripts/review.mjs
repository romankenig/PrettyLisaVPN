import process from "node:process";
import { chromium } from "@playwright/test";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

// Production artifact in an isolated browser profile; only the API is a fixture.
// These screenshots and navigation tests do not claim live proxy acceptance.
const extension = path.resolve("dist");
const { backend } = JSON.parse(
  await readFile(path.join(extension, "build-identity.json"), "utf8"),
);
const website =
  backend === "https://api.test.prettylisavpn.com"
    ? "https://test.prettylisavpn.com"
    : "https://prettylisavpn.com";
const profile = await mkdtemp(path.join(tmpdir(), "pl-chrome-review-"));
const output = path.resolve("review");
await mkdir(output, { recursive: true });
const launch = (offline = false) =>
  chromium.launchPersistentContext(profile, {
    channel: "chromium",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !["appdata", "localappdata"].includes(key.toLowerCase()),
        ),
      ),
      APPDATA: path.join(profile, "isolated-appdata"),
      LOCALAPPDATA: path.join(profile, "isolated-localappdata"),
    },
    headless: true,
    viewport: { width: 480, height: 600 },
    offline,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
let context = await launch();
const id = "11111111-1111-4111-8111-111111111111";
const device = "22222222-2222-4222-8222-222222222222";
const errors = [];
let metadataReads = 0;
let billingAvailable = true;
let showPackages = false;
let otpAvailable = false;
let billingState = "FREE";
let guest = false;
let deviceResponse = "valid";
let otherDeviceRevoked = false;
let deviceReads = 0;
let limited = false;
const restrictedRequests = [];
const otherDevice = "33333333-3333-4333-8333-333333333333";
const demoKeys = [];
let allocationGate;
let allocationStarted;
let allocationCalls = 0;
const allocationKeys = [];
let supportReport;
let supportPosts = 0;
let supportGate;
let loseSupportResponse = true;

async function nativeFixture(worker) {
  await worker.evaluate(() => {
    // Deliberate lifecycle fixture, never a real data-plane connection claim.
    chrome.runtime.connectNative = () => {
      let listener;
      return {
        onMessage: {
          addListener: (value) => {
            listener = value;
          },
        },
        onDisconnect: { addListener: () => {} },
        disconnect: () => {},
        postMessage: (message) => {
          globalThis.setTimeout(
            () =>
              listener({
                id: message.id,
                status: ["hello", "hello_v2", "identity"].includes(
                  message.action,
                )
                  ? "OK"
                  : "DOWN",
                version: "1.2.0",
                installation: message.seed,
              }),
            0,
          );
        },
      };
    };
  });
}

async function mockAPI() {
  context.on("serviceworker", (worker) => {
    void nativeFixture(worker);
  });
  for (const worker of context.serviceWorkers()) await nativeFixture(worker);
  context.on("page", (page) =>
    page.on("pageerror", (e) => errors.push(e.message)),
  );
  await context.route("https://ipwho.is/**", (route) => {
    metadataReads++;
    const vpn = new URL(route.request().url()).pathname !== "/";
    return route.fulfill({
      json: {
        success: true,
        ip: vpn ? "81.31.245.143" : "192.0.2.1",
        country_code: vpn ? "NL" : "RU",
        city: vpn ? null : "Moscow",
      },
    });
  });
  await context.route("https://ipinfo.io/**", (route) =>
    route.fulfill({ json: { ip: "192.0.2.1", country: "RU", city: "Moscow" } }),
  );
  await context.route(`${website}/account/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Fixture billing portal</title>",
    }),
  );
  await context.route(`${backend}/**`, async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/auth/request-otp" && !otpAvailable)
      return route.fulfill({
        status: 502,
        contentType: "text/html",
        body: "Bad gateway",
      });
    if (limited && /^\/(vpn|billing|support|messages)\b/.test(p)) {
      restrictedRequests.push(p);
      return route.fulfill({
        status: 403,
        json: { error: { code: "device_limit_reached" } },
      });
    }
    if (p === "/billing/overview" && !billingAvailable)
      return route.fulfill({
        status: 503,
        json: { error: { code: "BILLING_UNAVAILABLE" } },
      });
    let value;
    let status = 200;
    if (p === "/version") value = { application_version: "1.4.1+gfixture" };
    else if (p === "/auth/request-otp") value = { status: "accepted" };
    else if (p === "/auth/demo" || p === "/auth/verify-otp") {
      guest = p === "/auth/demo";
      if (guest) {
        const body = route.request().postDataJSON();
        assert.equal(body.platform, "CHROME_EXTENSION");
        assert.match(body.device_key, /^[a-f0-9]{64}$/);
        demoKeys.push(body.device_key);
      }
      value = {
        session_id: id,
        access_token: "fixture-access",
        refresh_token: "fixture-refresh",
        user: { id },
        device: { id: device, status: limited ? "PENDING" : "ACTIVE" },
      };
    } else if (p === "/auth/logout") value = {};
    else if (p === "/me")
      value = {
        id,
        email: guest ? null : "preview@example.com",
        plan: guest ? "DEMO" : "FREE",
        active_device_count: limited ? 5 : guest ? 1 : 2,
        device_limit_reached: limited,
        entitlements: { free_seconds_usable: guest ? 900 : 3600 },
      };
    else if (p === "/vpn/countries")
      value = {
        autopilot: { available: true },
        countries: [
          { country_code: "NL", available: true, quality: 98 },
          { country_code: "DE", available: false, quality: 0 },
          // US is an advertised fixture capability, not a claim about live fleet readiness.
          { country_code: "US", available: true, quality: 90 },
        ],
      };
    else if (p === "/devices/" + otherDevice + "/preferences")
      value = {
        revision: 2,
        pending: true,
        available: ["wireguard"],
        rules: {
          mode: "exclude",
          methods: [],
          automatic: false,
          include: [],
          exclude: ["11111111-1111-4111-8111-000000000001"],
        },
      };
    else if (p === "/devices") {
      deviceReads++;
      // GET /devices is a top-level list for every plan (devices/router.py).
      const current = {
        id: device,
        installation_id: id,
        device_name: guest ? "Chrome DEMO" : "Chrome Preview",
        platform: "CHROME_EXTENSION",
        is_current: true,
        status: limited ? "PENDING" : "ACTIVE",
        created_at: "2026-11-04T10:00:00Z",
        updated_at: "2026-11-04T12:00:00Z",
        revoked_at: null,
        last_login_at: guest ? null : "2026-11-04T12:00:00Z",
      };
      value = guest
        ? [current]
        : [
            current,
            {
              ...current,
              id: otherDevice,
              installation_id: otherDevice,
              device_name: "Other device",
              is_current: false,
              status: otherDeviceRevoked ? "REVOKED" : "ACTIVE",
            },
          ];
      if (deviceResponse === "invalid") value = { devices: value };
      if (deviceResponse === "empty") value = [];
      if (deviceResponse === "unavailable") {
        status = 503;
        value = { error: { code: "device_service_unavailable" } };
      }
    } else if (p === "/devices/activate") {
      if (!otherDeviceRevoked) {
        status = 409;
        value = { error: { code: "device_limit_reached" } };
      } else {
        limited = false;
        value = { id: device, status: "ACTIVE" };
      }
    } else if (
      p === "/devices/" + otherDevice &&
      route.request().method() === "DELETE"
    ) {
      otherDeviceRevoked = true;
      value = { status: "revoked", device: { id: otherDevice } };
    } else if (
      p === "/devices/" + device &&
      route.request().method() === "DELETE"
    ) {
      value = { status: "revoked", device: { id: device } };
    } else if (p === "/billing/overview")
      value = {
        plan: billingState === "FREE" ? "FREE" : "PREMIUM",
        status: billingState,
        cards: showPackages
          ? [1, 3, 12].map((term, i) => {
              const amount = [39900, 99900, 349900][i];
              return {
                id: "a".repeat(32) + "." + i + "." + amount + ".RUB",
                term,
                amount_minor: amount,
                currency: "RUB",
                original_amount_minor: 49900 * term,
                monthly_minor: [39900, 33300, 29200][i],
                recommended: term === 12,
                titles: {
                  en: term + " months",
                  ru: ["1 месяц", "3 месяца", "12 месяцев"][i],
                },
                usd_preview: {
                  amount_minor: [499, 1199, 4399][i],
                  original_amount_minor: 700 * term,
                  monthly_minor: [500, 400, 370][i],
                },
              };
            })
          : [],
        paid_until: billingState === "FREE" ? null : "2030-01-01T10:00:00Z",
        auto_renew: false,
        current_price:
          billingState === "FREE"
            ? null
            : { amount_minor: 19900, currency: "RUB" },
        payment_method: null,
        new_contract_required: billingState !== "ACTIVE",
        provider_mode: "LIVE",
        payment_operations_available: true,
        actions:
          billingState === "ACTIVE" ? ["CANCEL", "RENEW"] : ["SUBSCRIBE"],
        offers: [
          {
            id,
            plan: "PREMIUM",
            period: "MONTH",
            prices: {
              RUB: { amount_minor: 19900 },
              USD: { amount_minor: 399 },
            },
          },
        ],
      };
    else if (p === "/billing/portal")
      value = {
        url: `${website}/account/#handoff=` + "a".repeat(43),
      };
    else if (p === "/support/requests" && route.request().method() === "POST") {
      supportPosts++;
      if (supportGate) await supportGate;
      const body = route.request().postDataBuffer().toString();
      const match = body.match(/name="report"\r\n\r\n([^\r]+)/);
      assert.ok(match);
      supportReport = JSON.parse(match[1]);
      assert.equal(supportReport.reply_email, "reply@example.com");
      assert.equal(supportReport.diagnostics.platform, "CHROME_EXTENSION");
      assert.match(body, /filename="screenshot-1"/);
      if (loseSupportResponse) {
        loseSupportResponse = false;
        return route.abort("failed");
      }
      value = { request_id: supportReport.request_id, status: "ACCEPTED" };
    } else if (p.startsWith("/support/requests/")) {
      if (supportReport)
        value = { request_id: supportReport.request_id, status: "ACCEPTED" };
      else {
        status = 404;
        value = { error: { code: "SUPPORT_NOT_FOUND" } };
      }
    } else if (p === "/vpn/traffic/services")
      value = {
        services: [
          "youtube",
          "telegram",
          "vk",
          "gosuslugi",
          "dzen",
          "ok",
          "mail",
          "yandex",
          "max",
          "ozon",
          "rutube",
          "wildberries",
        ].map((slug, index) => ({
          id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`,
          slug,
          name:
            slug === "youtube"
              ? "YouTube"
              : slug === "telegram"
                ? "Telegram"
                : slug,
          icon: slug,
          domains: [slug + ".com", "*." + slug + ".com"],
          category: index < 2 ? "popular" : "whitelist",
          popularity_rank: index + 1,
        })),
      };
    else if (p === "/vpn/sessions/current") {
      value = null;
    } else if (p === "/vpn/sessions") {
      allocationCalls++;
      allocationKeys.push(route.request().headers()["idempotency-key"]);
      allocationStarted?.();
      if (allocationGate) await allocationGate;
      status = 503;
      value = { error: { code: "VPN_NO_AVAILABLE_NODE" } };
    } else {
      status = 404;
      value = { error: { code: "NOT_FOUND" } };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(value),
    });
  });
}
try {
  await mockAPI();
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const extensionId = new URL(worker.url()).host;
  // Exercise the actual generated CSP in the extension service worker.
  assert.equal(
    await worker.evaluate(
      async () =>
        (await (await globalThis.fetch("https://ipwho.is/")).json())
          .country_code,
    ),
    "RU",
  );
  let page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.locator('input[type="email"]').waitFor();
  await page.evaluate(() =>
    chrome.runtime.sendMessage({
      type: "selectMethods",
      methods: ["https_proxy"],
    }),
  );
  assert.equal(
    await page.evaluate(async () => {
      for (const weight of [400, 500, 600, 700]) {
        const faces = await globalThis.document.fonts.load(
          `${weight} 16px Rubik`,
          "PrettyLisaVPN Привет Grüße español français",
        );
        if (!faces.length || faces.some((face) => face.status !== "loaded"))
          return false;
      }
      return true;
    }),
    true,
    "Bundled Rubik must load at every UI weight",
  );
  // All six complete locales and document destinations on the installed artifact.
  for (const [lang, name, picker] of [
    ["en", "english", "язык"],
    ["de", "deutsch", "language"],
    ["fr", "français", "sprache"],
    ["es", "español", "langue"],
    ["zh", "中文", "idioma"],
    ["ru", "русский", "语言"],
  ]) {
    await page.getByRole("button", { name: picker, exact: true }).click();
    assert.equal(await page.locator(".language-options button").count(), 6);
    await page.getByRole("button", { name, exact: true }).click();
    await page.reload();
    await page.locator(".language-trigger").filter({ hasText: lang }).waitFor();
    const base =
      "https://prettylisavpn.com" + (lang === "ru" ? "" : "/" + lang);
    for (const key of ["terms", "privacy", "refunds", "payments"])
      assert.equal(
        await page.locator(`a[href="${base}/legal/${key}/"]`).count(),
        1,
      );
    assert.equal(await page.locator(`a[href="${base}/"]`).count(), 1);
    assert.equal(
      await page.evaluate(() => globalThis.document.body.scrollWidth > 480),
      false,
    );
    await page.screenshot({ path: path.join(output, `login-${lang}.png`) });
  }
  assert.equal(await page.getByText("открыть вход во вкладке").count(), 0);
  assert.equal(
    await page.getByText("Вход сохраняется", { exact: false }).count(),
    0,
  );
  await page
    .getByRole("button", { name: "попробовать без регистрации" })
    .click();
  await page.getByText("гость", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("куда подключаемся").isDisabled(), true);
  assert.match(
    await page
      .getByRole("combobox", { name: "куда подключаемся" })
      .textContent(),
    /автопилот/,
  );
  await page.getByText("DEMO ⏳", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "подключить", exact: true })
      .isEnabled(),
    true,
  );
  await page
    .getByRole("button", {
      name: "выбор локации — после регистрации",
      exact: true,
    })
    .waitFor();
  assert.equal(
    await page.getByText("доступно после регистрации", { exact: true }).count(),
    0,
  );
  await page.screenshot({ path: path.join(output, "demo-home.png") });
  assert.equal(
    await page.getByRole("combobox", { name: "способы подключения" }).count(),
    0,
  );
  assert.equal(
    await page.getByRole("switch", { name: "автоподбор способа" }).count(),
    0,
  );
  await page.getByRole("button", { name: "настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "расширенные настройки способы подключения" })
    .click();
  await page
    .getByRole("checkbox", { name: "все способы", exact: true })
    .waitFor();
  assert.equal(
    (
      await page.evaluate(() =>
        chrome.runtime.sendMessage({ type: "snapshot" }),
      )
    ).value.account.plan,
    "DEMO",
  );
  const openDevices = async () => {
    await page.getByRole("button", { name: "настройки", exact: true }).click();
    await page
      .getByRole("button", {
        name: "устройства управление доступом к аккаунту",
      })
      .click();
  };
  await openDevices();
  await page
    .getByRole("heading", { name: "Chrome DEMO", exact: true })
    .waitFor({ timeout: 5000 })
    .catch((error) => {
      assert.deepEqual(errors, []);
      throw error;
    });
  assert.equal(
    await page.getByText("это устройство", { exact: true }).count(),
    1,
  );
  assert.equal(await page.getByText("—", { exact: true }).count(), 1);
  await page.screenshot({ path: path.join(output, "demo-devices.png") });
  for (const mode of ["invalid", "unavailable", "empty"]) {
    deviceResponse = mode;
    await openDevices();
    if (mode === "empty") {
      await page.waitForFunction(
        () => !globalThis.document.querySelector("nav button:disabled"),
      );
      assert.equal(await page.locator("[role=alert]").count(), 0);
    } else {
      await page.locator("[role=alert]").waitFor();
    }
    assert.equal(
      await page
        .getByRole("heading", { name: "Chrome DEMO", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("heading", { name: "устройства", exact: true })
        .count(),
      1,
    );
    assert.deepEqual(errors, []);
  }
  deviceResponse = "valid";
  await openDevices();
  await page
    .getByRole("heading", { name: "Chrome DEMO", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "главная", exact: true }).click();
  await page.close();
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.getByText("гость", { exact: true }).waitFor();
  assert.equal(await page.getByText("15:00", { exact: true }).count(), 1);
  // Real MV3 worker termination verifies recovery, not the reported enable-toggle issue.
  const cdp = await context.newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  await page.reload();
  // Chromium can reuse Playwright's Worker object after restarting its JS
  // context, without emitting another serviceworker event. Restore the native
  // fixture explicitly; the component setup poll must recover without a reload.
  await nativeFixture(
    context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker")),
  );
  await page.getByText("гость", { exact: true }).waitFor();
  assert.equal(
    (
      await page.evaluate(() =>
        chrome.runtime.sendMessage({ type: "snapshot" }),
      )
    ).ok,
    true,
  );
  await cdp.detach();
  await page.getByRole("button", { name: "назад к авторизации" }).click();
  await page
    .getByRole("button", { name: "попробовать без регистрации" })
    .click();
  await page.getByText("гость", { exact: true }).waitFor();
  assert.equal(demoKeys.length, 2);
  assert.equal(demoKeys[0], demoKeys[1]);
  await page
    .getByRole("button", { name: "войти или зарегистрироваться" })
    .click();
  await page.getByLabel("ваша почта").fill("preview@example.com");
  await page.screenshot({ path: path.join(output, "login-fixture.png") });
  await page.getByRole("button", { name: "получить код" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "SERVICE_UNAVAILABLE" })
    .waitFor();
  assert.equal(await page.getByLabel("код из письма").count(), 0);
  await page.screenshot({ path: path.join(output, "otp-gateway-failure.png") });
  otpAvailable = true;
  await page.getByRole("button", { name: "получить код" }).click();
  await page.getByLabel("код из письма").waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.close(); // Switching to webmail closes a real action popup.
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.getByLabel("код из письма").waitFor();
  assert.equal(
    await page.getByLabel("ваша почта").inputValue(),
    "preview@example.com",
  );
  assert.equal(
    await page
      .getByRole("button", { name: /отправить код повторно/ })
      .isDisabled(),
    true,
  );
  await page.screenshot({
    path: path.join(output, "otp-reopened-fixture.png"),
  });
  await page.getByLabel("код из письма").fill("123456");
  await page.getByRole("button", { name: "войти", exact: true }).click();
  await page.getByText("preview@example.com", { exact: true }).waitFor();
  await context.close();
  // Start offline so a restored fixture token never reaches the real API before
  // routes are installed. This is a genuine browser/profile restart.
  context = await launch(true);
  await mockAPI();
  await context.setOffline(false);
  page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.getByText("preview@example.com", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("код из письма").count(), 0);
  assert.equal(
    (await page.evaluate(() => chrome.storage.local.get("auth"))).auth
      .refresh_token,
    "fixture-refresh",
  );
  const picker = page.locator("button.country[role=combobox]");
  await picker.click();
  await page.getByRole("option", { name: /Нидерланды/ }).waitFor();
  assert.equal(
    await page.getByRole("option", { name: /Германия/ }).isDisabled(),
    true,
  );
  for (const code of ["nl", "de", "us"])
    assert.equal(
      await page
        .locator(`.country-options use[href="flags/countries.svg#${code}"]`)
        .count(),
      1,
    );
  await page.screenshot({
    path: path.join(output, "country-flags-fixture.png"),
  });
  await page.getByRole("option", { name: /Нидерланды/ }).click();
  assert.match(await picker.textContent(), /Нидерланды/);
  await picker.press("ArrowDown"); // Skip unavailable DE.
  await picker.press("Enter");
  assert.match(await picker.textContent(), /Соединенные Штаты/);
  await picker.press("Home");
  await picker.press("Enter");
  assert.match(await picker.textContent(), /автопилот/);
  await picker.click();
  await picker.press("Escape");
  assert.equal(await page.getByRole("listbox").count(), 0);
  await picker.click();
  await page.getByText("preview@example.com", { exact: true }).click();
  assert.equal(await page.getByRole("listbox").count(), 0);

  assert.equal(await page.getByLabel("Что защищаем").count(), 1);
  await page.getByLabel("Что защищаем").selectOption("include");
  await page.getByRole("button", { name: /^выбрать сервисы/ }).click();
  assert.equal(
    await page
      .getByRole("checkbox", { name: "YouTube", exact: true })
      .isChecked(),
    true,
  );
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Telegram", exact: true })
      .isChecked(),
    true,
  );
  assert.equal(await page.locator(".service-option svg").count(), 12);
  const serviceOrder = () =>
    page.locator(".service-option .service-name").allTextContents();
  const stableOrder = await serviceOrder();
  await page.getByRole("checkbox", { name: "YouTube", exact: true }).uncheck();
  assert.deepEqual(await serviceOrder(), stableOrder);
  await page.getByRole("checkbox", { name: "vk", exact: true }).check();
  assert.deepEqual(await serviceOrder(), stableOrder);
  await page.getByRole("checkbox", { name: "vk", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "YouTube", exact: true }).check();
  assert.deepEqual(await serviceOrder(), stableOrder);

  assert.equal(
    await page
      .locator(".service-name")
      .filter({ hasText: "YouTube" })
      .evaluate((el) => globalThis.getComputedStyle(el).textTransform),
    "none",
  );
  await page.getByRole("searchbox").fill("YouTube");
  assert.equal(await page.locator(".service-option").count(), 1);
  await page.getByRole("searchbox").fill("");
  await page.locator(".service-menu").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, "service-multiselect.png") });
  assert.equal(await page.getByLabel("Маска сайта").count(), 0);
  await page.getByRole("button", { name: /добавить свой сервис/ }).click();
  const ownService = page.getByRole("dialog", { name: "добавить свой сервис" });
  await ownService.waitFor();
  await page.screenshot({ path: path.join(output, "add-own-service.png") });
  await page.getByLabel("Маска сайта").fill("https://bad.example/path");
  await ownService
    .getByRole("button", { name: "добавить", exact: true })
    .click();
  await ownService.getByRole("alert").waitFor();
  await page.getByLabel("Маска сайта").fill("*.example.org");
  await page.getByRole("button", { name: "добавить", exact: true }).click();
  await page.getByRole("button", { name: "сохранить", exact: true }).click();
  assert.equal(await page.locator(".selected-service-icons svg").count(), 2);
  await page.reload();
  assert.equal(await page.getByLabel("Что защищаем").inputValue(), "include");
  await page.getByRole("button", { name: /^выбрать сервисы/ }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: /^youtube$/i }).isChecked(),
    true,
  );
  await page.getByLabel("удалить *.example.org", { exact: true }).waitFor();
  await page.getByRole("button", { name: "закрыть", exact: true }).click();
  await page.getByLabel("Что защищаем").selectOption("exclude");
  await page.getByRole("button", { name: /^выбрать сервисы/ }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: /^youtube$/i }).isChecked(),
    false,
  );
  await page.getByRole("button", { name: "закрыть", exact: true }).click();
  await page.getByRole("button", { name: /^выбрать сервисы/ }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: "vk", exact: true }).isChecked(),
    true,
  );
  assert.equal(await page.locator(".service-option input:checked").count(), 10);
  await page.screenshot({ path: path.join(output, "service-exclusions.png") });
  await page.getByRole("searchbox").press("Escape");
  assert.equal(
    await page.getByRole("dialog", { name: "выбрать сервисы" }).count(),
    0,
  );
  await page.getByLabel("Что защищаем").selectOption("all");
  await page.getByRole("button", { name: "настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "расширенные настройки способы подключения" })
    .click();
  assert.equal(
    await page.getByRole("checkbox", { name: "Автоподбор маршрута" }).count(),
    0,
  );
  await page.screenshot({ path: path.join(output, "all-browser-traffic.png") });
  await page.getByRole("button", { name: "главная", exact: true }).click();
  await nativeFixture(context.serviceWorkers()[0]);
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "disconnect" }));
  await page.evaluate(() =>
    chrome.storage.local.set({ nativeIdentity: false }),
  );
  // Idle recovery may already have confirmed no lease. Gate allocation itself
  // so cancellation is exercised regardless of whether preflight has finished.
  let releaseAllocation;
  allocationGate = new Promise((resolve) => {
    releaseAllocation = resolve;
  });
  const allocationEntered = new Promise((resolve) => {
    allocationStarted = resolve;
  });
  const allocationsBefore = allocationCalls;
  await page.getByRole("button", { name: "подключить", exact: true }).click();
  await page.getByRole("button", { name: "отключить", exact: true }).waitFor();
  await page.locator(".status .loading-spinner").waitFor();
  await allocationEntered;
  await page.screenshot({ path: path.join(output, "connecting-spinner.png") });
  await page.getByRole("button", { name: "отключить", exact: true }).click();
  await page
    .getByText("не подключено", { exact: true })
    .waitFor({ timeout: 2000 });
  releaseAllocation();
  allocationGate = undefined;
  allocationStarted = undefined;
  await page.getByText("не подключено", { exact: true }).waitFor();
  // Cleanup may recover an ambiguous allocation using the original journal.
  // Cancellation must never start another method or a new allocation identity.
  assert.ok(allocationCalls > allocationsBefore);
  assert.ok(allocationKeys[allocationsBefore]);
  assert.equal(new Set(allocationKeys.slice(allocationsBefore)).size, 1);

  // Presentation-only snapshots exercise the connected row and every plan.
  // They never claim a real proxy route or change the worker's lease state.
  await page.evaluate(() => {
    globalThis.presentationSend = chrome.runtime.sendMessage.bind(
      chrome.runtime,
    );
    globalThis.presentationOverride = {};
    chrome.runtime.sendMessage = async (message, ...args) => {
      const result = await globalThis.presentationSend(message, ...args);
      if (message.type === "snapshot" && result.ok)
        return {
          ...result,
          value: { ...result.value, ...globalThis.presentationOverride },
        };
      return result;
    };
  });
  const account = (
    await page.evaluate(() => chrome.runtime.sendMessage({ type: "snapshot" }))
  ).value.account;
  await page.evaluate(() => {
    globalThis.presentationOverride = {
      phase: "CONNECTING",
      attemptedMethods: ["wireguard"],
      preparingMethod: true,
    };
  });
  await page.getByText("пробую WireGuard…", { exact: true }).waitFor();
  await page.evaluate(() => {
    globalThis.presentationOverride = {
      phase: "CONNECTING",
      attemptedMethods: ["wireguard"],
      switchingMethod: true,
    };
  });
  await page.getByText("WireGuard не подключился", { exact: true }).waitFor();
  await page.evaluate(() => {
    globalThis.presentationOverride = {
      phase: "FAILED",
      attemptedMethods: ["wireguard_relay"],
    };
  });
  await page.getByText("WireGuard+ не подключился", { exact: true }).waitFor();
  assert.equal(await page.locator(".network-location").count(), 0);
  const failedMetadataReads = metadataReads;
  await page.waitForTimeout(1800);
  assert.equal(
    metadataReads,
    failedMetadataReads,
    "failed state started a location request",
  );
  await page.getByRole("button", { name: "подключить", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "отключить", exact: true }).count(),
    0,
  );
  await page
    .getByText("первое подключение может занять несколько минут", {
      exact: true,
    })
    .waitFor();
  if (await page.locator('[role="status"] .loading-spinner').count())
    throw Error("A failed method must not retain the connection spinner");
  await page.evaluate(() => {
    globalThis.presentationOverride = {
      phase: "VERIFYING",
      attemptedMethods: ["wireguard", "vless_reality"],
    };
  });
  await page
    .getByText("WireGuard не подключился, пробую VLESS Reality…", {
      exact: true,
    })
    .waitFor();
  await page.screenshot({ path: path.join(output, "method-progress.png") });
  await page.evaluate(() => {
    globalThis.presentationOverride = {};
  });
  await page.evaluate((account) => {
    globalThis.presentationOverride = {
      account: {
        ...account,
        plan: "DEMO",
        entitlements: {
          free_seconds_usable: 862,
          free_running_sessions: 1,
          quota_observed_at: new Date().toISOString(),
        },
      },
    };
  }, account);
  await page.getByText("DEMO ⏳", { exact: true }).waitFor();
  const balance = page.locator(".balance b");
  const before = await balance.innerText();
  await page.waitForFunction(
    (previous) =>
      globalThis.document.querySelector(".balance b")?.textContent !== previous,
    before,
  );
  const after = await balance.innerText();
  const seconds = (value) =>
    value
      .split(":")
      .reduce((minutes, value) => minutes * 60 + Number(value), 0);
  assert.ok(
    seconds(after) < seconds(before),
    "visible balance must decrease without another API response",
  );
  for (const [plan, emoji] of [
    ["PREMIUM", "⭐"],
    ["PLATINUM", "💎"],
    ["FREE", "🕊️"],
  ]) {
    await page.evaluate(
      (account) => {
        globalThis.presentationOverride = { account };
      },
      { ...account, plan },
    );
    await page.getByText(`${plan} ${emoji}`, { exact: true }).waitFor();
    assert.equal(
      await page
        .locator(".plan-name")
        .evaluate((el) => globalThis.getComputedStyle(el).textTransform),
      "none",
    );
  }
  await page.evaluate(() => {
    globalThis.presentationOverride = {
      phase: "CONNECTED",
      method: "wireguard_relay",
      country: "NL",
      ip: "81.31.245.143",
    };
  });
  await page.locator(".connection").waitFor();
  await page
    .locator(".active-method")
    .getByText("WireGuard+", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "сменить способ подключения", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "сменить способ подключения" })
    .waitFor();
  await page.screenshot({
    path: path.join(output, "reset-method-confirmation.png"),
  });
  await page
    .getByRole("dialog", { name: "сменить способ подключения" })
    .getByRole("button", { name: "закрыть", exact: true })
    .click();

  const originalPresentation = await page.evaluate(
    () => globalThis.presentationOverride,
  );
  for (const mode of ["include", "exclude"]) {
    await page.evaluate(
      ({ mode, account }) => {
        globalThis.presentationOverride = {
          phase: "CONNECTED",
          ip: "81.31.245.143",
          country: "NL",
          account: { ...account, plan: "PREMIUM" },
          traffic: {
            mode,
            include: { services: [], masks: [] },
            exclude: { services: [], masks: [] },
          },
        };
      },
      { mode, account },
    );
    const mainLocation = page
      .locator(".card")
      .filter({ has: page.getByRole("heading", { name: "куда подключаемся" }) })
      .locator(".connection");
    const selectedLocation = page.locator(".traffic-settings .connection");
    await mainLocation
      .getByText(mode === "include" ? "Moscow, Россия" : "Нидерланды", {
        exact: true,
      })
      .waitFor();
    await selectedLocation
      .getByText(mode === "include" ? "Нидерланды" : "Moscow, Россия", {
        exact: true,
      })
      .waitFor();
    await page.screenshot({ path: path.join(output, `locations-${mode}.png`) });
  }
  for (const phase of ["DISCONNECTED", "FAILED", "CONNECTING", "VERIFYING"]) {
    await page.evaluate((phase) => {
      globalThis.presentationOverride = {
        ...globalThis.presentationOverride,
        phase,
      };
    }, phase);
    await page.waitForFunction(
      () =>
        globalThis.document.querySelectorAll(".network-location").length === 0,
    );
    const reads = metadataReads;
    await page.waitForTimeout(1800);
    assert.equal(metadataReads, reads, `${phase} started a location request`);
  }
  await page.evaluate((original) => {
    globalThis.presentationOverride = original;
  }, originalPresentation);
  await page.waitForFunction(
    () => globalThis.document.querySelectorAll(".connection").length === 1,
  );
  await page.locator(".connection").scrollIntoViewIfNeeded();
  for (const [lang, name, pickerLabel] of [
    ["en", "english", "язык"],
    ["de", "deutsch", "language"],
    ["fr", "français", "sprache"],
    ["es", "español", "langue"],
    ["zh", "中文", "idioma"],
    ["ru", "русский", "语言"],
  ]) {
    await page.getByRole("button", { name: pickerLabel, exact: true }).click();
    await page.getByRole("button", { name, exact: true }).click();
    const countryName = new Intl.DisplayNames([lang], { type: "region" }).of(
      "NL",
    );
    await page
      .locator(".connection")
      .getByText(countryName, { exact: true })
      .waitFor();
    assert.ok(
      (await page.locator(".connection").innerText()).includes("81.31.245.143"),
    );
    assert.equal(await picker.isDisabled(), true);
    assert.equal(await page.getByText(/https proxy ·/i).count(), 0);
    await page.screenshot({
      path: path.join(output, `connected-country-${lang}-fixture.png`),
    });
  }
  await page.evaluate(() => {
    chrome.runtime.sendMessage = globalThis.presentationSend;
  });
  await picker.waitFor();
  await page.waitForFunction(
    () => !globalThis.document.querySelector('[role="combobox"]').disabled,
  );
  await page.getByRole("button", { name: "настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "расширенные настройки способы подключения" })
    .click();
  await page
    .getByRole("heading", { name: "расширенные настройки", exact: true })
    .waitFor();
  // Every native method is selectable; the sole selected HTTPS method cannot
  // be unchecked until another method is selected (never allow an empty list).
  assert.equal(
    await page
      .locator(".method-grid input[type=checkbox]:not(:disabled)")
      .count(),
    22,
  );
  assert.equal(
    await page
      .getByRole("checkbox", { name: "HTTPS proxy", exact: true })
      .isChecked(),
    true,
  );
  assert.equal(
    await page
      .getByRole("checkbox", { name: "WireGuard", exact: true })
      .isDisabled(),
    false,
  );
  assert.equal(await page.locator(".method-help").count(), 0);
  const automatic = page.getByRole("switch", { name: "автоподбор способа" });
  await automatic.click();
  await page.waitForFunction(
    () => !globalThis.document.querySelector('[role="switch"]').checked,
  );
  assert.equal(await page.locator(".method-grid input:checked").count(), 1);
  await automatic.click();
  await page.waitForFunction(
    () => globalThis.document.querySelector('[role="switch"]').checked,
  );
  await page.screenshot({ path: path.join(output, "advanced-fixture.png") });
  await page.getByRole("button", { name: "← назад", exact: true }).click();
  await page.getByRole("heading", { name: "настройки", exact: true }).waitFor();
  for (const [screen, label] of [
    ["home", "главная"],
    ["settings", "настройки"],
    ["about", "о приложении"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.screenshot({ path: path.join(output, `${screen}-fixture.png`) });
  }
  assert.equal(await page.locator("details.card").count(), 0);
  assert.equal(
    await page
      .locator('a[href="https://prettylisavpn.com/legal/privacy/"]')
      .count(),
    1,
  );
  await page.getByRole("button", { name: "настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "устройства управление доступом к аккаунту" })
    .click();
  await page.getByText("Chrome Preview", { exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, "devices-fixture.png") });
  page.once("dialog", (dialog) => dialog.accept());
  const otherCard = page.locator("section.card").filter({
    has: page.getByRole("heading", { name: "Other device", exact: true }),
  });
  await otherCard.locator(".device-open").click();
  const youtubeRemote = page
    .locator(".device-editor")
    .getByRole("checkbox", { name: "YouTube" });
  await youtubeRemote.waitFor();
  assert.equal(await youtubeRemote.isChecked(), true);
  await page.screenshot({ path: path.join(output, "device-settings.png") });
  await page.locator(".device-tools button").first().click();
  await otherCard.locator("button.primary").click();
  await otherCard.waitFor({ state: "detached" });
  assert.equal(
    await page.getByText("доступ отозван", { exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "главная", exact: true }).click();
  await page.getByRole("button", { name: "улучшить", exact: true }).click();
  await page.getByRole("heading", { name: "FREE 🕊️", exact: true }).waitFor();
  await page
    .getByRole("heading", { name: "PREMIUM ⭐", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "купить", exact: true }).waitFor();
  await page.screenshot({
    path: path.join(output, "subscription-fixture.png"),
  });
  // A tab opened by an extension worker can navigate before Playwright attaches
  // request interception. Capture the real destination and create a blank tab,
  // then navigate it only after attachment so fixture handoffs never hit the site.
  const billingWorker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await billingWorker.evaluate((website) => {
    const createTab = chrome.tabs.create.bind(chrome.tabs);
    globalThis.billingReviewDestination = null;
    chrome.tabs.create = (details, ...args) => {
      if (details.url?.startsWith(`${website}/account/`)) {
        globalThis.billingReviewDestination = details.url;
        chrome.tabs.create = createTab;
        return createTab({ ...details, url: "about:blank" }, ...args);
      }
      return createTab(details, ...args);
    };
  }, website);
  const [portal] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("button", { name: "купить", exact: true }).click(),
  ]);
  const destination = await billingWorker.evaluate(
    () => globalThis.billingReviewDestination,
  );
  assert.equal(
    destination,
    `${website}/account/#handoff=` +
      "a".repeat(43) +
      "&action=pay&client=chrome",
  );
  await portal.goto(destination);
  assert.equal(portal.url(), destination);
  assert.equal(await portal.title(), "Fixture billing portal");
  await portal.close();
  billingState = "ACTIVE";
  await page.evaluate(() =>
    globalThis.dispatchEvent(new globalThis.Event("focus")),
  );
  await page.getByRole("button", { name: "продлить", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("heading", { name: "PREMIUM ⭐", exact: true })
      .count(),
    1,
  );
  await page.getByText(/осталось дней:/).waitFor();
  await page.screenshot({ path: path.join(output, "subscription-active.png") });
  await billingWorker.evaluate((website) => {
    const createTab = chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create = (details, ...args) => {
      if (details.url?.startsWith(`${website}/account/`)) {
        globalThis.billingReviewDestination = details.url;
        chrome.tabs.create = createTab;
        return createTab({ ...details, url: "about:blank" }, ...args);
      }
      return createTab(details, ...args);
    };
  }, website);
  const [cancelPortal] = await Promise.all([
    context.waitForEvent("page"),
    page
      .getByRole("button", { name: "отменить подписку", exact: true })
      .click(),
  ]);
  assert.equal(
    await billingWorker.evaluate(() => globalThis.billingReviewDestination),
    `${website}/account/#handoff=` +
      "a".repeat(43) +
      "&action=cancel&client=chrome",
  );
  await cancelPortal.close();
  billingState = "CANCELED";
  await page.evaluate(() =>
    globalThis.dispatchEvent(new globalThis.Event("focus")),
  );
  await page.getByRole("button", { name: "купить", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("heading", { name: "PREMIUM ⭐", exact: true })
      .count(),
    1,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "отменить подписку", exact: true })
      .count(),
    0,
  );
  await page.getByText(/осталось дней:/).waitFor();
  await page.screenshot({
    path: path.join(output, "subscription-canceled.png"),
  });
  showPackages = true;
  await page.evaluate(() =>
    globalThis.dispatchEvent(new globalThis.Event("focus")),
  );
  const packageView = page.locator(".package-picker");
  await packageView.waitFor();
  await packageView.screenshot({ path: path.join(output, "packages-rub.png") });
  await packageView.locator(".native-package").nth(1).click();
  assert.match(await packageView.locator(".package-pay").innerText(), /999/);
  await packageView.getByText("USD", { exact: true }).click();
  assert.equal(await packageView.locator(".package-pay").count(), 0);
  await packageView.screenshot({ path: path.join(output, "packages-usd.png") });
  showPackages = false;
  billingState = "FREE";
  billingAvailable = false;
  await page.reload();
  await page.getByRole("button", { name: "улучшить", exact: true }).click();
  await page.getByTestId("billing-reference-prices").waitFor();
  assert.match(
    await page.getByTestId("billing-reference-prices").textContent(),
    /399/,
  );
  assert.doesNotMatch(
    await page.getByTestId("billing-reference-prices").textContent(),
    /\$5/,
  );
  await page.screenshot({
    path: path.join(output, "subscription-offline.png"),
  });
  billingAvailable = true;

  await page.getByRole("button", { name: "о приложении", exact: true }).click();
  assert.equal(await page.locator(".faq-entry").count(), 9);
  assert.equal(
    await page
      .locator(".credit")
      .evaluate(
        (node) =>
          node.ownerDocument.defaultView.getComputedStyle(node).textTransform,
      ),
    "none",
  );
  assert.match(await page.locator(".credit").textContent(), /Lisa$/);
  const telegram = page.locator('a[href="https://t.me/prettylisavpn"]');
  assert.equal(await telegram.count(), 1);
  assert.equal(await telegram.getAttribute("target"), "_blank");
  assert.equal(
    await page.locator('b[title="1.4.1+gfixture"]').textContent(),
    "1.4.1",
  );
  await telegram.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, "about-telegram.png") });
  const faqTitle = page.getByRole("heading", { name: "FAQ", exact: true });
  assert.equal(await faqTitle.count(), 1);
  assert.equal(
    await faqTitle.evaluate(
      (node) =>
        node.ownerDocument.defaultView.getComputedStyle(node).textTransform,
    ),
    "none",
  );
  const premiumFAQ = page
    .locator(".faq-entry")
    .filter({ has: page.getByText("что даёт ⭐ PREMIUM?", { exact: true }) });
  await premiumFAQ.locator("summary").click();
  assert.equal(await premiumFAQ.locator("p").count(), 7);
  assert.equal(
    await premiumFAQ
      .locator("summary")
      .evaluate(
        (node) =>
          node.ownerDocument.defaultView.getComputedStyle(node).textTransform,
      ),
    "none",
  );
  await premiumFAQ.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, "faq-premium.png") });
  await premiumFAQ.locator("summary").click();
  const splitFAQ = page.locator(".faq-entry").filter({
    has: page.getByText("как выбрать сайты для VPN?", { exact: true }),
  });
  await splitFAQ.locator("summary").click();
  assert.match(
    await splitFAQ.innerText(),
    /сохранение отключает VPN; после этого подключитесь снова/,
  );
  await page.screenshot({ path: path.join(output, "faq-split.png") });
  await splitFAQ.locator("summary").click();
  const troubleshootingFAQ = page.locator(".faq-entry").filter({
    has: page.getByText("vpn не подключается. что делать?", { exact: true }),
  });
  await troubleshootingFAQ.locator("summary").click();
  assert.equal(await troubleshootingFAQ.locator("p").count(), 4);
  await page.screenshot({ path: path.join(output, "faq-troubleshoot.png") });
  await troubleshootingFAQ
    .getByRole("button", { name: "поддержку", exact: true })
    .click();
  await page.getByLabel("тема", { exact: true }).fill("Тестовая форма");
  await page
    .getByLabel("что случилось?")
    .fill("Локальная проверка интерфейса; сообщение не отправляется.");
  await page
    .getByLabel("email для ответа", { exact: true })
    .fill("reply@example.com");
  await page.getByLabel("скриншоты", { exact: true }).setInputFiles({
    name: "fixture.png",
    mimeType: "image/png",
    buffer: await readFile(path.join(extension, "icon.png")),
  });
  await page.locator(".support-image img").waitFor();
  await page.getByText("посмотреть логи", { exact: true }).click();
  await page.screenshot({ path: path.join(output, "support-attachments.png") });
  await page.evaluate(() => {
    globalThis.supportPresentationSend = chrome.runtime.sendMessage;
    globalThis.supportSnapshotCount = 0;
    chrome.runtime.sendMessage = async (...args) => {
      const response = await globalThis.supportPresentationSend(...args);
      if (args[0]?.type === "snapshot" && response.ok) {
        response.value.error = "NETWORK_ERROR";
        globalThis.supportSnapshotCount++;
      }
      return response;
    };
  });
  await page.waitForFunction(() => globalThis.supportSnapshotCount > 0);
  assert.equal(
    await page.getByText("NETWORK_ERROR", { exact: true }).count(),
    0,
  );
  let releaseSupport;
  supportGate = new Promise((resolve) => {
    releaseSupport = resolve;
  });
  await page.getByRole("button", { name: "отправить", exact: true }).click();
  await page.locator(".global-activity .loading-spinner").waitFor();
  await page.screenshot({ path: path.join(output, "support-loading.png") });
  releaseSupport();

  // Lost POST response is reconciled automatically without a second click.
  await page.getByText("обращение принято.", { exact: false }).waitFor();
  assert.equal(supportPosts, 1);
  await page.evaluate(() => {
    chrome.runtime.sendMessage = globalThis.supportPresentationSend;
  });
  // This scenario tests HTTPS admission; native-host installation is tested separately.
  await page.evaluate(() =>
    chrome.runtime.sendMessage({
      type: "selectMethods",
      methods: ["https_proxy"],
    }),
  );
  await page.getByRole("button", { name: "главная", exact: true }).click();
  await page.getByRole("button", { name: "подключить", exact: true }).click();
  await page
    .getByText("сейчас нет доступных прокси-серверов.", { exact: false })
    .waitFor();
  assert.equal(await page.getByText("подключено", { exact: true }).count(), 0);
  const state = await page.evaluate(() =>
    chrome.storage.session.get("private"),
  );
  assert.equal(state.private.phase, "FAILED");
  const settings = await page.evaluate(() =>
    chrome.proxy.settings.get({ incognito: false }),
  );
  assert.notEqual(settings.levelOfControl, "controlled_by_this_extension");
  await page.getByRole("button", { name: "язык", exact: true }).click();
  await page.getByRole("button", { name: "english", exact: true }).click();
  await page.getByRole("button", { name: "settings", exact: true }).click();
  await page.getByText("manage account access").waitFor();
  await page.getByRole("button", { name: "language", exact: true }).click();
  await page.getByRole("button", { name: "русский", exact: true }).click();
  await openDevices();
  const currentCard = page.locator("section.card").filter({
    has: page.getByRole("heading", { name: "Chrome Preview", exact: true }),
  });
  await currentCard.waitFor();
  const readsBeforeRevoke = deviceReads;
  page.once("dialog", (dialog) => dialog.accept());
  await currentCard.locator("button.primary").click();
  await page.getByLabel("ваша почта").waitFor();
  assert.equal(
    deviceReads,
    readsBeforeRevoke,
    "revoked current device must not refetch an authenticated list",
  );
  assert.equal(await page.locator("[role=alert]").count(), 0);
  limited = true;
  otherDeviceRevoked = false;
  await page.getByLabel("ваша почта").fill("pending@example.com");
  await page.getByRole("button", { name: "получить код" }).click();
  await page.getByLabel("код из письма").fill("123456");
  await page.getByRole("button", { name: "войти", exact: true }).click();
  await page.getByText("достигнут лимит устройств", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "подключить", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "о приложении", exact: true })
      .isDisabled(),
    true,
  );
  await page.screenshot({ path: path.join(output, "device-limit-home.png") });
  await page
    .getByRole("button", { name: "управлять устройствами", exact: true })
    .first()
    .click();
  await page.getByText("ожидает свободного места", { exact: true }).waitFor();
  await page.screenshot({
    path: path.join(output, "device-limit-devices.png"),
  });
  assert.deepEqual(restrictedRequests, []);
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .locator("section.card")
    .filter({
      has: page.getByRole("heading", { name: "Other device", exact: true }),
    })
    .getByRole("button")
    .click();
  await page.locator(".device-limit").waitFor({ state: "hidden" });
  assert.equal(limited, false);
  assert.equal(
    await page
      .getByRole("button", { name: "о приложении", exact: true })
      .isEnabled(),
    true,
  );
  await page.screenshot({
    path: path.join(output, "device-limit-unlocked.png"),
  });
  await page.getByRole("button", { name: "настройки", exact: true }).click();
  const logoutRoute = `${backend}/auth/logout`;
  await context.route(logoutRoute, (route) => route.abort());
  let logoutDialogs = 0;
  page.on("dialog", async (dialog) => {
    logoutDialogs++;
    await dialog.dismiss();
  });
  await page.locator("button.setting.danger").click();
  await page.getByLabel("ваша почта").waitFor({ timeout: 2000 });
  assert.equal(logoutDialogs, 0);
  assert.equal(
    (await page.evaluate(() => chrome.storage.local.get("auth"))).auth,
    null,
  );
  await context.unroute(logoutRoute);
  assert.deepEqual(errors, []);
  console.log(
    "Installed MV3 artifact: reopened OTP, browser restart, Home/Settings/About, devices, support, languages and honest failure passed. API fixtures; no live proxy claim.",
  );
} catch (error) {
  const current = context
    .pages()
    .find((page) => page.url().endsWith("popup.html"));
  if (current)
    await current.screenshot({ path: path.join(output, "failure.png") });
  throw error;
} finally {
  await context.close();
  // The unique directory was created by this script under the OS temp folder.
  assert.ok(profile.startsWith(path.join(tmpdir(), "pl-chrome-review-")));
  await rm(profile, { recursive: true, force: true });
}
