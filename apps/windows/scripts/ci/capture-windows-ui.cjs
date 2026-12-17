/* eslint @typescript-eslint/no-require-imports: "off" */
/* global console, process, setTimeout, URL, fetch, AbortSignal, require, document, window, getComputedStyle */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const { chromium } = require("playwright-core");

const evidencePath = process.env.DEVICE_BACKEND_EVIDENCE_PATH;
const deviceEvidence = evidencePath
  ? JSON.parse(fs.readFileSync(evidencePath, "utf8"))
  : null;
const billingEvidencePath = process.env.BILLING_BACKEND_EVIDENCE_PATH;
const billingEvidence = billingEvidencePath
  ? JSON.parse(fs.readFileSync(billingEvidencePath, "utf8"))
  : null;
const accountEmail = deviceEvidence?.account_email || "ui-review@example.com";
const frontendVersion = JSON.parse(
  fs.readFileSync("package.json", "utf8"),
).version;
const webviewProfile = fs.mkdtempSync(
  path.join(os.tmpdir(), "prettylisavpn-ui-"),
);
const output = path.resolve("artifacts/ui-review");
fs.mkdirSync(output, { recursive: true });
if (deviceEvidence)
  fs.copyFileSync(evidencePath, path.join(output, "device-response.json"));
if (billingEvidence)
  fs.copyFileSync(
    billingEvidencePath,
    path.join(output, "billing-response.json"),
  );
const executable = path.resolve(
  "src-tauri/target/debug/prettylisavpn-windows.exe",
);
fs.copyFileSync(executable, path.join(output, "PrettyLisaVPN-UI-review.exe"));
fs.writeFileSync(
  path.join(output, "README.txt"),
  [
    "PrettyLisaVPN native Windows UI review",
    "Commit: " + (process.env.GITHUB_SHA || "local"),
    "Source head: " + (process.env.PR_HEAD_SHA || "local"),
    "Frontend version: " + frontendVersion,
    "Channel: preview",
    "Run: " + (process.env.GITHUB_RUN_ID || "local"),
    "Attempt: " + (process.env.GITHUB_RUN_ATTEMPT || "local"),
    "Debug Tauri executable; captured through its real WebView2 on Windows.",
    deviceEvidence
      ? "Devices replay actual backend HTTP responses from disposable CI PostgreSQL; auth and node agent are simulated. No live account was accessed."
      : "Account, devices and countries are loopback-only synthetic fixtures.",
    "Announcements and acknowledgements use --simulate-messages; real cross-device delivery is not tested.",
    "Primary PNGs capture the real native window, including the custom application title bar.",
    "Extra *-content.png files capture the fixed WebView canvas (only collections scroll).",
    "This review uses synthetic adapters, never real VPN traffic. The shared executor attempts every selected fixture once with per-method budgets; an explicit synthetic success scenario verifies method reset and reconnect.",
    "No WireGuard service, keys or session API are used in this UI review; real tunnel acceptance is separate.",
    "This exe is a UI review build, not a production VPN distribution.",
    "It targets http://127.0.0.1:8000; run mock-ui-api.py to use the fixtures.",
    "WebView2 Runtime is required. The downloadable development client manages an official WireGuard installation separately.",
    "No installer or code signing is included.",
  ].join("\n") + "\n",
);
fs.copyFileSync(
  "scripts/ci/mock-ui-api.py",
  path.join(output, "mock-ui-api.py"),
);
fs.copyFileSync(
  "scripts/ci/billing-fixtures.json",
  path.join(output, "billing-fixtures.json"),
);
const log = fs.openSync(path.join(output, "capture-process.log"), "w");
const api = spawn(
  "python",
  ["scripts/ci/mock-ui-api.py", "--simulate-billing", "--simulate-messages"],
  {
    stdio: ["ignore", log, log],
  },
);
let app;
let browser;
let page;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForUrl(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // The fixture service or WebView2 is still starting.
    }
    await delay(500);
  }
  throw new Error("Timed out waiting for " + url);
}

function nativeWindow(action, name) {
  const result = spawnSync(
    "pwsh",
    [
      "-NoProfile",
      "-File",
      path.resolve("scripts/ci/capture-native-window.ps1"),
      "-AppProcessId",
      String(app.pid),
      "-OutputPath",
      path.join(output, name + ".png"),
      "-Action",
      action,
    ],
    { encoding: "utf8", timeout: 60000 },
  );
  if (result.error || result.status !== 0) {
    throw new Error(
      "Native window " + action + " failed: " + (result.stderr || result.error),
    );
  }
}

async function screenshot(name) {
  await page.evaluate(async () => {
    const sample = "Съешь ещё этих мягких французских булок 0123456789";
    for (const weight of [400, 600, 700]) {
      const faces = await document.fonts.load(weight + ' 16px "Rubik"', sample);
      if (!faces.length || faces.some((face) => face.status !== "loaded"))
        throw new Error("Bundled Rubik failed to load at weight " + weight);
    }
    await document.fonts.ready;
    for (const node of document.querySelectorAll(
      "body, h1, h2, button, input:not([type=radio]):not([type=checkbox]), nav a",
    )) {
      if (!getComputedStyle(node).fontFamily.startsWith("Rubik"))
        throw new Error("Expected Rubik on " + node.tagName);
    }
  });
  await page.evaluate(() => {
    for (const brand of document.querySelectorAll(".product-name")) {
      if (brand.innerText !== "PrettyLisaVPN")
        throw new Error("Product name must preserve PrettyLisaVPN casing");
    }
    for (const button of document.querySelectorAll(
      "button, select, option, .method-checkbox, .connection-attempt, .connection-info, .upgrade-plan",
    )) {
      if (
        button.matches(".faq-select, .faq-select option, .faq-answer button")
      ) {
        if (getComputedStyle(button).textTransform !== "none")
          throw new Error("FAQ must preserve PREMIUM and original name casing");
        continue;
      }
      if (
        getComputedStyle(button).textTransform !== "lowercase" &&
        !button.matches(".plan-currencies button")
      )
        throw new Error(
          "Interface labels must use lowercase text: " + button.className,
        );
    }
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await delay(300);
  const layout = await page.evaluate(() => {
    const main = document.querySelector("main");
    const bad = [];
    const languageMenu = document.querySelector(".language-menu");
    if (languageMenu) {
      const bounds = languageMenu.getBoundingClientRect();
      if (
        bounds.left < 0 ||
        bounds.top < 0 ||
        bounds.right > window.innerWidth ||
        bounds.bottom > window.innerHeight ||
        languageMenu.scrollWidth > languageMenu.clientWidth + 1 ||
        languageMenu.scrollHeight > languageMenu.clientHeight + 1
      )
        bad.push("language menu exceeds window or clips its options");
    }
    for (const node of [
      document.documentElement,
      document.body,
      main,
      ...document.querySelectorAll(
        ".connection-card, .home-workspace, .sidebar, .sidebar-versions, .sidebar-versions > div, .settings-devices, .subscription-scroll, .payment-choice",
      ),
    ]) {
      if (
        node &&
        ((node.scrollHeight > node.clientHeight + 1 &&
          !node.matches(".connection-card") &&
          !["auto", "scroll"].includes(getComputedStyle(node).overflowY)) ||
          (node.scrollWidth > node.clientWidth + 1 &&
            // The popup intentionally extends beyond the narrow sidebar.
            !(languageMenu && node.matches(".sidebar"))))
      )
        bad.push(
          `${node.className || node.tagName} (${node.scrollHeight}/${node.clientHeight}, ${node.scrollWidth}/${node.clientWidth})`,
        );
    }
    return bad;
  });
  if (layout.length)
    throw new Error(
      "Content clips outside a scrollable viewport: " + layout.join(", "),
    );
  const chromeLabels = {
    ru: ["Свернуть", "Закрыть"],
    en: ["Minimize", "Close"],
    zh: ["最小化", "关闭"],
    es: ["Minimizar", "Cerrar"],
    de: ["Minimieren", "Schließen"],
    fr: ["Réduire", "Fermer"],
  };
  const locale = await page.locator("html").getAttribute("lang");
  for (const name of chromeLabels[locale])
    await page.getByRole("button", { name, exact: true }).waitFor();
  nativeWindow("Capture", name);
  await page.screenshot({
    path: path.join(output, name + "-content.png"),
    fullPage: true,
  });
}

async function main() {
  await waitForUrl("http://127.0.0.1:8000/me");
  app = spawn(executable, [], {
    env: {
      ...process.env,
      PRETTYLISA_UI_REVIEW_SCOPE: require("node:crypto").randomUUID(),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        "--remote-debugging-port=9222 --disable-gpu",
      WEBVIEW2_USER_DATA_FOLDER: webviewProfile,
    },
    stdio: ["ignore", log, log],
  });
  await waitForUrl("http://127.0.0.1:9222/json/version");
  browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  for (let attempt = 0; attempt < 60; attempt++) {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => {
        try {
          const host = new URL(candidate.url()).hostname;
          return host === "tauri.localhost" || host === "localhost";
        } catch {
          return false;
        }
      });
    if (page) break;
    await delay(500);
  }
  if (!page) throw new Error("Native Tauri WebView page not found");
  page.setDefaultTimeout(15000);
  await page.getByRole("heading", { name: "вход по email" }).waitFor();
  const syntheticVpn = await page.evaluate(
    () => document.documentElement.dataset.vpnReview,
  );
  if (syntheticVpn !== "synthetic")
    throw new Error(
      "Review tunnel dependencies must be injected before any VPN action",
    );
  if ((await page.locator("#login-help").innerText()).endsWith("."))
    throw new Error("Login helper must have no trailing dot");
  await page
    .locator(".sidebar-versions > div")
    .filter({ has: page.locator("dt", { hasText: /^Frontend$/ }) })
    .getByText(frontendVersion, { exact: true })
    .waitFor();
  await page
    .locator(".sidebar-versions > div")
    .filter({ has: page.locator("dt", { hasText: /^Backend$/ }) })
    .getByText(
      deviceEvidence?.version.application_version.split(/[+-]/)[0] || "0.40.1",
      {
        exact: true,
      },
    )
    .waitFor();
  const navigation = await page
    .getByRole("navigation")
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => ({
        label: link.getAttribute("aria-label"),
        text: link.textContent,
        icon: Boolean(link.querySelector("svg")),
      })),
    );
  if (
    JSON.stringify(navigation.map((link) => link.label)) !==
      JSON.stringify(["главная", "настройки", "о приложении"]) ||
    navigation.some((link) => link.text.trim() || !link.icon)
  )
    throw new Error("Expected ordered icon-only navigation");
  const logo = page.locator(".window-titlebar img");
  await logo.waitFor();
  if (!(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)))
    throw new Error("Original lock icon did not load");
  const navItems = page.getByRole("navigation").getByRole("link");
  for (const item of await navItems.all()) {
    if (
      (await item.getAttribute("aria-disabled")) !== "true" ||
      (await item.getAttribute("href")) !== null
    )
      throw new Error("Authentication navigation must be disabled");
    await item.click({ force: true });
  }
  await page.getByRole("heading", { name: "вход по email" }).waitFor();
  await page.getByText("отправим одноразовый код", { exact: true }).waitFor();
  if (await page.getByText("без пароля", { exact: true }).count())
    throw new Error("Passwordless eyebrow must be removed");
  const emailField = page.getByPlaceholder("example@email.com");
  const appearance = await page.evaluate(() => {
    const input = document.querySelector("#login-email");
    const icon = document.querySelector(".window-titlebar img");
    const version = document.querySelector(".sidebar-versions dt");
    const alpha = (color) => {
      return color.startsWith("rgba(")
        ? Number(color.slice(color.lastIndexOf(",") + 1, -1))
        : 1;
    };
    return {
      placeholderAlpha: alpha(getComputedStyle(input, "::placeholder").color),
      inputAlpha: alpha(getComputedStyle(input).color),
      iconBackgroundAlpha: alpha(getComputedStyle(icon).backgroundColor),
      versionAlpha: alpha(getComputedStyle(version).color),
      lowercase: getComputedStyle(document.body).textTransform === "lowercase",
    };
  });
  if (
    appearance.placeholderAlpha > 0.3 ||
    appearance.inputAlpha !== 1 ||
    appearance.iconBackgroundAlpha !== 0 ||
    appearance.versionAlpha >= 1 ||
    !appearance.lowercase
  )
    throw new Error(
      "Unexpected login appearance: " + JSON.stringify(appearance),
    );
  await screenshot("01-login");
  await emailField.fill("User@Example.COM");
  if ((await emailField.inputValue()) !== "User@Example.COM")
    throw new Error("Input must preserve the entered value");
  await screenshot("01b-login-filled");
  await emailField.fill("");

  await page.getByRole("button", { name: "продолжить", exact: true }).click();
  await page.getByText("Введите корректный email.", { exact: true }).waitFor();
  await screenshot("02-login-validation");

  await page.getByLabel("Email", { exact: true }).fill(accountEmail);
  await page.getByRole("button", { name: "продолжить", exact: true }).click();
  await page
    .getByRole("heading", { name: "введите код", exact: true })
    .waitFor();
  await screenshot("03-otp");
  await page
    .getByRole("button", { name: "изменить email", exact: true })
    .click();
  if (
    (await page.getByLabel("Email", { exact: true }).inputValue()) !==
    accountEmail
  )
    throw new Error("Email was lost on back navigation");
  await page.getByRole("button", { name: "продолжить", exact: true }).click();
  await page.getByLabel("Шестизначный код", { exact: true }).waitFor();

  await page.getByLabel("Шестизначный код", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "подтвердить", exact: true }).click();
  const update = page.getByRole("dialog", {
    name: "стало удобнее",
    exact: true,
  });
  await update.waitFor();
  const beforeRead = await (
    await fetch("http://127.0.0.1:8000/ui-review/message-receipts")
  ).json();
  if (beforeRead.acknowledged !== 0 || beforeRead.attempts !== 0)
    throw new Error("Showing a message must not acknowledge it");
  await screenshot("03a-account-message");
  await update.getByRole("button", { name: "понятно", exact: true }).click();
  await update.getByRole("alert").waitFor();
  await screenshot("03b-message-confirmation-error");
  await update.getByRole("button", { name: "понятно", exact: true }).click();
  const promotion = page.getByRole("dialog", {
    name: "специальное предложение",
    exact: true,
  });
  await promotion.waitFor();
  await screenshot("03c-account-promotion");
  await promotion
    .getByRole("button", { name: "посмотреть подписку", exact: true })
    .click();
  await promotion.waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "подписка", exact: true }).waitFor();
  const afterRead = await (
    await fetch("http://127.0.0.1:8000/ui-review/message-receipts")
  ).json();
  if (afterRead.acknowledged !== 2 || afterRead.attempts !== 3)
    throw new Error(
      "Message acknowledgements must be confirmed before navigation",
    );
  await fetch("http://127.0.0.1:8000/ui-review/messages-scenario", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: "mandatory" }),
  });
  await page.reload();
  const mandatory = page.getByRole("dialog", {
    name: "обновите PrettyLisaVPN",
    exact: true,
  });
  await mandatory.waitFor();
  for (const name of ["позже", "понятно", "показать сообщение позже"]) {
    if (await mandatory.getByRole("button", { name, exact: true }).count())
      throw new Error("Mandatory message has a dismissal action");
  }
  await page.keyboard.press("Escape");
  await mandatory.waitFor();
  await mandatory
    .getByRole("button", { name: "скачать обновление", exact: true })
    .waitFor();
  await screenshot("03d-mandatory-message");
  await mandatory
    .getByRole("button", { name: "скачать обновление", exact: true })
    .click();
  await mandatory
    .getByRole("button", { name: "закрыть", exact: true })
    .waitFor();
  await page.bringToFront();
  await screenshot("03d2-message-link-opened");
  await mandatory.getByRole("button", { name: "закрыть", exact: true }).click();
  await mandatory.waitFor({ state: "detached" });
  await page.reload();
  await mandatory.waitFor();
  if (
    await mandatory
      .getByRole("button", { name: "закрыть", exact: true })
      .count()
  )
    throw new Error("Required link must lock again on a new launch");
  await fetch("http://127.0.0.1:8000/ui-review/messages-scenario", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: "none" }),
  });
  // Known mandatory popups revalidate without another login or local dismissal.
  await mandatory.waitFor({ state: "detached", timeout: 45000 });
  await screenshot("03e-message-withdrawn");
  await fetch("http://127.0.0.1:8000/ui-review/messages-scenario", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: "repeat" }),
  });
  await page.reload();
  const repeating = page.getByRole("dialog", {
    name: "напоминание PrettyLisaVPN",
    exact: true,
  });
  await repeating.waitFor();
  await screenshot("03f-repeating-message");
  await page.keyboard.press("Escape");
  await repeating.waitFor({ state: "detached" });
  await page.reload();
  await repeating.waitFor();
  await repeating.getByRole("button", { name: "закрыть", exact: true }).click();
  await repeating.waitFor({ state: "detached" });
  const afterRepeat = await (
    await fetch("http://127.0.0.1:8000/ui-review/message-receipts")
  ).json();
  if (afterRepeat.attempts !== afterRead.attempts)
    throw new Error("Repeating modes must never ACK");
  await fetch("http://127.0.0.1:8000/ui-review/messages-scenario", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: "none" }),
  });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "главная", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "PrettyLisaVPN", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "куда подключиться", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Не подключено", exact: true })
    .waitFor();
  for (const item of await page
    .getByRole("navigation")
    .getByRole("link")
    .all()) {
    if (
      !(await item.getAttribute("href")) ||
      (await item.getAttribute("aria-disabled")) === "true"
    )
      throw new Error("Authenticated navigation must be enabled");
  }
  await page.getByText("203.0.113.42", { exact: true }).waitFor();
  await page.getByText("PREMIUM ⭐", { exact: true }).waitFor();
  await page
    .getByRole("heading", { name: "что защищаем", exact: true })
    .waitFor();
  const trafficMode = page.getByRole("combobox", {
    name: "режим трафика",
    exact: true,
  });
  if (
    !(await trafficMode.isEnabled()) ||
    (await trafficMode.locator("option").count()) !== 3
  )
    throw new Error("Traffic dropdown must offer all three modes");
  if (await page.locator(".traffic-edit").count())
    throw new Error("Full-traffic mode must not show service selection");
  if ((await page.locator(".account-summary").innerText()).includes("статус"))
    throw new Error("Account status must be removed");
  await screenshot("04-home");
  const automaticRoute = page.getByRole("switch", {
    name: "Автоподбор маршрута",
  });
  if (await automaticRoute.count())
    throw new Error("Automatic routing belongs only in advanced settings");
  async function authRecovery(mode) {
    const response = await fetch(
      "http://127.0.0.1:8000/ui-review/auth-recovery",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      },
    );
    if (!response.ok) throw new Error("Auth recovery fixture unavailable");
  }
  await authRecovery("outage");
  await page
    .getByRole("button", { name: "Обновить главную", exact: true })
    .click();
  await page.locator(".account-home [role=alert]").waitFor({ timeout: 25000 });
  if (
    !(await page.locator(".account-summary").isVisible()) ||
    (await page.getByRole("heading", { name: "вход по email" }).count())
  )
    throw new Error(
      "A temporary refresh outage must retain the signed-in Home",
    );
  await screenshot("04-home-auth-outage");
  await authRecovery("recovered");
  await page
    .getByRole("button", { name: "Обновить главную", exact: true })
    .click();
  await page.locator(".account-home [role=alert]").waitFor({ state: "hidden" });
  const authEvidence = await (
    await fetch("http://127.0.0.1:8000/ui-review/auth-recovery")
  ).json();
  if (authEvidence.attempts < 2 || !authEvidence.same_operation)
    throw new Error(
      "Refresh retries must retain their persisted operation identifier",
    );
  await screenshot("04-home-auth-recovered");
  if (await page.locator(".traffic-mode .current-location").count())
    throw new Error("Full-traffic mode must have only one location");
  for (const mode of ["include", "exclude"]) {
    await trafficMode.selectOption(mode);
    await page.locator(".traffic-mode .current-location").waitFor();
    if ((await page.locator(".current-location").count()) !== 2)
      throw new Error("Split modes require two location blocks");
    await screenshot("04-home-location-" + mode);
  }
  await trafficMode.selectOption("all");
  await page
    .locator(".traffic-mode .current-location")
    .waitFor({ state: "detached" });
  if (await page.locator(".traffic-edit").count())
    throw new Error("Service picker must be hidden in all mode");
  await trafficMode.selectOption("include");
  await page
    .getByRole("button", { name: "Выбрать сервисы", exact: true })
    .click();
  const trafficDialog = page.getByRole("dialog", {
    name: "Выбрать сервисы",
    exact: true,
  });
  await trafficDialog
    .getByRole("switch", { name: "YouTube", exact: true })
    .check();
  await trafficDialog
    .getByRole("switch", { name: "Instagram", exact: true })
    .check();
  // This scenario deliberately checks two logos followed by custom masks.
  // Telegram is now present in the complete first-use defaults catalog.
  await trafficDialog
    .getByRole("switch", { name: "Telegram", exact: true })
    .uncheck();
  const selectedNames = await trafficDialog
    .locator('[data-testid="traffic-group-selected"]')
    .getByRole("switch")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("aria-label")),
    );
  if (selectedNames.indexOf("Instagram") >= selectedNames.indexOf("YouTube"))
    throw Error("Selected services must be alphabetical");
  const serviceNames = await trafficDialog
    .getByRole("switch")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("aria-label")),
    );
  if (new Set(serviceNames).size !== serviceNames.length)
    throw Error("Services must not repeat between groups");
  await screenshot("04-traffic-selected-first");
  await trafficDialog
    .getByRole("button", { name: "Добавить свой сервис", exact: false })
    .click();
  await screenshot("04-traffic-service-colors");
  await trafficDialog
    .getByLabel("Маска сервиса", { exact: true })
    .fill(
      Array.from({ length: 32 }, (_, index) => `site${index}.example.com`).join(
        ", ",
      ),
    );
  await trafficDialog
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  await trafficDialog.evaluate((dialog) => {
    const body = dialog.querySelector(".traffic-dialog__body");
    if (
      dialog.scrollWidth > dialog.clientWidth + 1 ||
      body.scrollWidth > body.clientWidth + 1
    )
      throw new Error("Traffic picker must not scroll horizontally");
    if (dialog.getBoundingClientRect().bottom > window.innerHeight)
      throw new Error("Traffic picker controls must fit the native window");
    body.scrollTop = 0;
  });
  await screenshot("04-traffic-include");
  await trafficDialog
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await trafficMode.selectOption("exclude");
  await page
    .getByRole("button", { name: "Выбрать сервисы", exact: true })
    .click();
  if (
    await trafficDialog
      .getByRole("switch", { name: "YouTube", exact: true })
      .isChecked()
  )
    throw new Error("Traffic lists are not independent");
  await trafficDialog
    .getByRole("button", { name: "Рекомендуемые сервисы", exact: true })
    .click();
  const recommended = await trafficDialog
    .getByRole("switch", { checked: true })
    .count();
  if (recommended !== 10)
    throw new Error("Expected Android/Chrome's ten recommended exclusions");
  await screenshot("04-traffic-recommended-exclusions");
  await trafficDialog
    .getByRole("switch", { name: "Instagram", exact: true })
    .check();
  await trafficDialog.locator(".traffic-dialog__body").evaluate((body) => {
    body.scrollTop = 0;
  });
  await screenshot("04-traffic-exclude");
  await trafficDialog
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await trafficMode.selectOption("include");
  await page
    .getByRole("button", { name: "Выбрать сервисы", exact: true })
    .click();
  if (
    !(await trafficDialog
      .getByRole("switch", { name: "YouTube", exact: true })
      .isChecked())
  )
    throw new Error("Traffic selection was not saved");
  await trafficDialog
    .getByRole("button", { name: "Отмена", exact: true })
    .click();
  await trafficMode.selectOption("include");
  await page.locator(".traffic-selected__more").waitFor();
  await page.locator(".traffic-selected").evaluate((strip) => {
    const row = strip.getBoundingClientRect();
    if (
      strip.children.length < 4 ||
      strip.querySelectorAll("svg").length < 3 ||
      strip.children[2].getAttribute("aria-label") !== "site0.example.com"
    )
      throw new Error(
        "Custom service icons must follow the original service logos",
      );
    const picker = document
      .querySelector(".traffic-edit")
      .getBoundingClientRect();
    if (picker.top < row.bottom)
      throw new Error("Service picker must appear below selected icons");
    const icons = [...strip.children].map((node) =>
      node.getBoundingClientRect(),
    );
    if (
      icons.some(
        (icon) =>
          icon.width !== 20 ||
          icon.height !== 20 ||
          icon.right > row.right + 1 ||
          icon.top !== icons[0].top,
      )
    )
      throw new Error("Selected service icons must fit one compact row");
  });
  await screenshot("04-home-service-colors-overflow");
  await trafficMode.selectOption("all");
  await fetch("http://127.0.0.1:8000/ui-review/free-quota", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true }),
  });
  await page.getByRole("link", { name: "настройки", exact: true }).click();
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await page
    .getByRole("timer", { name: "Остаток Free" })
    .filter({ hasText: "10:15" })
    .waitFor();
  await screenshot("04-home-free-balance");
  await page.getByRole("link", { name: "улучшить план", exact: true }).click();
  await page.getByRole("heading", { name: "подписка", exact: true }).waitFor();
  await screenshot("04-home-free-upgrade-subscription");
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await fetch("http://127.0.0.1:8000/ui-review/free-quota", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true, extended: true }),
  });
  await page.getByRole("link", { name: "настройки", exact: true }).click();
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await page
    .getByRole("timer", { name: "Остаток Free" })
    .filter({ hasText: "180:00" })
    .waitFor();
  await screenshot("04-home-free-three-hours");
  await fetch("http://127.0.0.1:8000/ui-review/free-quota", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true, exhausted: true }),
  });
  await page.getByRole("link", { name: "настройки", exact: true }).click();
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await page.getByRole("timer").filter({ hasText: "00:00" }).waitFor();
  await screenshot("04-home-free-exhausted");
  await page.getByRole("button", { name: "Подключить", exact: true }).click();
  await page.getByRole("heading", { name: "подписка", exact: true }).waitFor();
  await page.getByText(/Бесплатный час на сегодня закончился/).waitFor();
  await page.getByRole("button", { name: "купить", exact: true }).waitFor();
  await screenshot("04-home-free-exhausted-premium");
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await fetch("http://127.0.0.1:8000/ui-review/free-quota", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  await page.getByRole("link", { name: "настройки", exact: true }).click();
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await page.getByText("PREMIUM ⭐", { exact: true }).waitFor();
  if (
    await page.getByRole("link", { name: "улучшить план", exact: true }).count()
  )
    throw new Error("Paid accounts must not show the Free upgrade button");
  const combo = page.locator(".location-trigger");
  await combo.click();
  await page.getByRole("listbox").waitFor();
  if (
    (await page
      .getByRole("group", { name: "топ", exact: true })
      .getByRole("option")
      .count()) !== 3
  )
    throw new Error("Expected top three countries");
  await screenshot("04a-home-dropdown");
  await page
    .getByRole("group", { name: "все страны", exact: true })
    .getByRole("option", { name: /Германия/ })
    .click();
  if (!(await combo.textContent()).includes("Германия"))
    throw new Error("Country choice failed");
  await screenshot("04b-home-country");
  await page.getByRole("button", { name: "Подключить", exact: true }).click();
  await page.getByText("Пробую WireGuard…", { exact: true }).waitFor();
  await page
    .getByText("Подбираем рабочий способ подключения…", { exact: true })
    .waitFor();
  await screenshot("04b-home-trying-wireguard");
  await page
    .getByText("WireGuard не подключился, пробую AmneziaWG…", { exact: true })
    .waitFor();
  await screenshot("04c-home-next-method");
  await page
    .getByText(
      "Не удалось подключиться выбранными способами. Попробуйте другую локацию или измените способы подключения.",
      { exact: true },
    )
    .waitFor({ timeout: 50_000 });
  if (
    await page.getByRole("heading", { name: "Подключено", exact: true }).count()
  )
    throw new Error("Placeholders must never report Connected");
  await screenshot("04d-home-methods-exhausted");
  await page.getByRole("button", { name: "Подключить", exact: true }).click();
  await page.getByRole("button", { name: "Отменить", exact: true }).click();
  await page
    .getByRole("heading", { name: "Не подключено", exact: true })
    .waitFor();
  await screenshot("04e-home-cancelled");
  await page.evaluate(() => {
    document.documentElement.dataset.vpnReviewConnect = "1";
    document.documentElement.dataset.vpnReviewAttempts = "";
  });
  await page.getByRole("button", { name: "Подключить", exact: true }).click();
  await page
    .getByRole("button", { name: "изменить способ подключения", exact: true })
    .waitFor();
  await screenshot("04f-home-method-reset");
  await page.locator(".connection-reset").evaluate((node) => {
    if (getComputedStyle(node).marginTop !== "0px")
      throw Error(
        "Reset icon must align with its protocol without the global button top margin",
      );
  });
  await page
    .getByRole("button", { name: "изменить способ подключения", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Изменить способ подключения?" })
    .waitFor();
  await screenshot("04g-method-reset-confirmation");
  await page.getByRole("button", { name: "отмена", exact: true }).click();
  if (
    (await page.evaluate(
      () => document.documentElement.dataset.vpnReviewAttempts,
    )) !== "wireguard,amneziawg"
  )
    throw Error("Cancelling confirmation changed the VPN method");
  await page
    .getByRole("button", { name: "изменить способ подключения", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "изменить способ подключения", exact: true })
    .click();
  await page
    .getByRole("button", { name: "да, переподключиться", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.vpnReviewAttempts ===
      "wireguard,amneziawg,wireguard,amneziawg",
  );
  await page.getByRole("button", { name: "Отключить", exact: true }).click();
  await page
    .getByRole("heading", { name: "Не подключено", exact: true })
    .waitFor();
  if (
    await page
      .getByRole("button", { name: "изменить способ подключения", exact: true })
      .count()
  )
    throw Error("Method reset must disappear without a current method");
  await page.evaluate(() => {
    delete document.documentElement.dataset.vpnReviewConnect;
  });

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "настройки", exact: true })
    .click();
  await page.getByRole("heading", { name: "настройки", exact: true }).waitFor();
  await screenshot("05-settings");
  await page.getByRole("link", { name: /расширенные настройки/i }).click();
  await page
    .getByRole("heading", { name: /^расширенные настройки$/i })
    .waitFor();
  if (
    await page
      .getByText(/Изменения применятся при следующем подключении/)
      .count()
  )
    throw new Error("Obsolete advanced-settings copy remains");
  await page
    .getByText("При прямом подключении сайт видит ваш обычный IP.", {
      exact: true,
    })
    .waitFor();
  if (!(await automaticRoute.isChecked()))
    throw new Error("Automatic routing must default on");
  await automaticRoute.uncheck();
  await page.waitForFunction(
    () =>
      JSON.parse(
        globalThis.localStorage.getItem("prettylisavpn:traffic:v1") || "null",
      )?.automatic_route === false,
  );
  await screenshot("05a-automatic-routing-off");
  await automaticRoute.check();
  await page.waitForFunction(
    () =>
      JSON.parse(
        globalThis.localStorage.getItem("prettylisavpn:traffic:v1") || "null",
      )?.automatic_route === true,
  );
  const initialMethodOrder = await page
    .locator(".method-grid label")
    .allTextContents();
  await page
    .getByRole("checkbox", { name: "WireGuard", exact: true })
    .uncheck();
  if (
    JSON.stringify(
      await page.locator(".method-grid label").allTextContents(),
    ) !== JSON.stringify(initialMethodOrder)
  )
    throw Error("Checkbox selection reordered method cards");
  await screenshot("05a-advanced-methods");
  await page
    .getByRole("checkbox", { name: "Salamander+", exact: true })
    .scrollIntoViewIfNeeded();
  await screenshot("05b-advanced-methods-bottom");
  await page.getByRole("link", { name: "← настройки", exact: true }).click();
  await page.getByRole("link", { name: /расширенные настройки/i }).click();
  if (
    await page
      .getByRole("checkbox", { name: "WireGuard", exact: true })
      .isChecked()
  )
    throw new Error("Method selection was not persisted");
  const selectedMethods = () =>
    page
      .locator(".method-grid label")
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.querySelector("input").checked)
          .map((label) => label.textContent),
      );
  const beforeRandom = await selectedMethods();
  await page
    .getByRole("button", { name: /случайный набор и порядок способов/i })
    .click();
  const firstRandom = await selectedMethods();
  if (
    !firstRandom.length ||
    JSON.stringify(firstRandom) === JSON.stringify(beforeRandom)
  )
    throw new Error("Random selection must change the nonempty ordered subset");
  await page
    .getByRole("button", { name: /случайный набор и порядок способов/i })
    .click();
  const nextRandom = await selectedMethods();
  if (
    !nextRandom.length ||
    JSON.stringify(nextRandom) === JSON.stringify(firstRandom)
  )
    throw new Error("Repeated random selection must change the ordered subset");
  await page.locator(".method-grid").evaluate((element) => {
    element.scrollTop = 0;
  });
  await screenshot("05c-advanced-randomized-methods");
  await page.getByRole("link", { name: "← настройки", exact: true }).click();
  await page.getByRole("link", { name: /расширенные настройки/i }).click();
  if (JSON.stringify(await selectedMethods()) !== JSON.stringify(nextRandom))
    throw new Error("Random method order was not persisted");
  await page.getByRole("checkbox", { name: /^все способы$/i }).check();
  await page.getByRole("link", { name: "← настройки", exact: true }).click();

  async function billingScenario(scenario) {
    const response = await fetch(
      "http://127.0.0.1:8000/ui-review/billing-scenario",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario }),
      },
    );
    if (!response.ok) throw new Error("Billing fixture scenario failed");
  }
  async function lastBillingCommand() {
    const response = await fetch(
      "http://127.0.0.1:8000/ui-review/billing-last-command",
    );
    if (!response.ok) throw new Error("Billing command fixture failed");
    return response.json();
  }
  await billingScenario("free");
  await page.getByRole("link", { name: /подписка/ }).click();
  await page.getByRole("heading", { name: "подписка", exact: true }).waitFor();
  await page.getByRole("button", { name: "купить", exact: true }).waitFor();
  if (
    (await page
      .getByRole("link", { name: "настройки", exact: true })
      .getAttribute("aria-current")) !== "page"
  )
    throw new Error("Settings must stay active on subscription");
  async function billingLanguage(code) {
    await page.locator(".language-trigger").click();
    await page.locator('[data-language="' + code + '"]').click();
    await page.waitForFunction(
      (lang) => document.documentElement.lang === lang,
      code,
    );
  }
  if (await page.locator(".plan-currencies").count())
    throw new Error("Offer currency must follow application language");
  if ((await page.getByLabel("цена в рублях").locator("del").count()) !== 1)
    throw new Error("Backend discount must be shown");
  await screenshot("05a-subscription-free");
  async function openWebsitePayment(name = "купить") {
    await page.evaluate(() => {
      delete document.documentElement.dataset.paymentReviewUrl;
      delete document.documentElement.dataset.paymentReviewDestination;
    });
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForFunction(
      () => document.documentElement.dataset.paymentReviewUrl === "opened",
    );
    if (
      (await page.evaluate(
        () => document.documentElement.dataset.paymentReviewDestination,
      )) !== "account"
    )
      throw new Error(
        "Payment entry must open the website account, never a provider",
      );
    if (
      (await page.getByRole("dialog").count()) ||
      (await lastBillingCommand())
    )
      throw new Error(
        "Client payment navigation created a native checkout or operation",
      );
  }
  await openWebsitePayment();
  await screenshot("05aa-purchase-website-rub");
  await billingLanguage("en");
  await page.getByLabel("price in dollars").waitFor();
  await openWebsitePayment("buy");
  await screenshot("05ab-purchase-website-usd");
  await billingLanguage("ru");
  for (const scenario of ["active", "canceled", "one-time", "user-canceled"]) {
    await billingScenario(scenario);
    await page
      .getByRole("button", { name: "обновить подписку", exact: true })
      .click();
    const action =
      scenario === "user-canceled" ? "купить" : "продлить подписку";
    await page.getByRole("button", { name: action, exact: true }).waitFor();
    if (scenario === "active") {
      const bounds = await page.locator(".subscription-page").boundingBox();
      if (
        !bounds ||
        bounds.width > (await page.evaluate(() => globalThis.innerWidth)) * 0.6
      )
        throw new Error(
          "Subscription card is still stretched across the window",
        );
    }
    if (await page.locator(".current-plan-summary").count())
      throw new Error("Paid subscription repeats the plan summary");
    await openWebsitePayment(action);
    if (
      await page
        .getByRole("button", { name: "изменить подписку", exact: true })
        .count()
    )
      throw new Error("Obsolete subscription management button remains");
    if (["active", "one-time"].includes(scenario))
      await openWebsitePayment("отменить подписку");
    if (
      scenario === "user-canceled" &&
      (await page
        .getByRole("button", { name: "отменить подписку", exact: true })
        .count())
    )
      throw new Error("Canceled one-time contract still offers cancellation");
    await page.locator(".subscription-scroll").evaluate((node) => {
      if (node.scrollHeight > node.clientHeight + 1)
        throw new Error("Paid subscription must fit without scrolling");
      const card = node.querySelector(".subscription-details");
      if (!card || card.getBoundingClientRect().bottom > window.innerHeight)
        throw new Error("Subscription actions must fit the native window");
    });
    await screenshot(`05c-subscription-${scenario}-website`);
  }
  await billingScenario("packages");
  await page
    .getByRole("button", { name: "обновить подписку", exact: true })
    .click();
  const packages = page.locator(".native-package");
  await packages.nth(2).waitFor();
  await packages.nth(2).scrollIntoViewIfNeeded();
  await page.locator(".package-pay").scrollIntoViewIfNeeded();
  await screenshot("05d-native-packages");
  await packages.nth(1).click();
  if (!(await page.locator(".package-pay").innerText()).includes("999"))
    throw new Error("Wrong package");
  await page.locator(".package-currencies button").last().click();
  await screenshot("05e-native-usd");
  if (await page.locator(".package-pay").count())
    throw new Error("Preview checkout");
  await billingScenario("error");
  await page
    .getByRole("button", { name: "обновить подписку", exact: true })
    .click();
  await page.getByRole("alert").waitFor();
  if (!(await page.getByLabel("цена в рублях").innerText()).includes("399"))
    throw new Error("Missing offline RUB offer");
  await billingLanguage("en");
  if (!(await page.getByLabel("price in dollars").innerText()).includes("5"))
    throw new Error("Missing offline USD offer");
  await billingLanguage("ru");
  if (await page.getByRole("dialog").count())
    throw new Error("Offline prices opened checkout");
  await screenshot("05f-subscription-unavailable");
  for (const scenario of ["sandbox", "disabled"]) {
    await billingScenario(scenario);
    await page
      .getByRole("button", { name: "обновить подписку", exact: true })
      .click();
    await page.getByRole("button", { name: "купить", exact: true }).waitFor();
    const purchase = page.getByRole("button", { name: "купить", exact: true });
    if (await purchase.count()) await purchase.click();
    if (
      (await page.getByRole("dialog").count()) ||
      (await lastBillingCommand())
    )
      throw new Error("Non-live provider enabled a payment operation");
    await screenshot(`05fa-provider-${scenario}-disabled`);
  }
  await billingScenario("sbp");
  await page
    .getByRole("button", { name: "обновить подписку", exact: true })
    .click();
  await page.getByText("следующее списание", { exact: true }).waitFor();
  await page
    .getByText("СБП · привязанный банковский счёт", { exact: true })
    .waitFor();
  await openWebsitePayment("продлить подписку");
  await screenshot("05fb-subscription-sbp");
  await page.evaluate(
    () => delete document.documentElement.dataset.paymentReviewUrl,
  );
  await page
    .getByRole("button", { name: "отменить подписку", exact: true })
    .click();
  await page.waitForFunction(
    () => document.documentElement.dataset.paymentReviewUrl === "opened",
  );
  if (await lastBillingCommand())
    throw new Error("Opening the portal must not start a charge");
  if (billingEvidence) {
    for (const [scenario, overview] of Object.entries(
      billingEvidence.snapshots,
    )) {
      await billingScenario(`server-${scenario}`);
      await page
        .getByRole("button", { name: "обновить подписку", exact: true })
        .click();
      await page
        .getByRole("button", { name: /^(купить|продлить подписку)$/ })
        .waitFor();
      const offer = overview.offers[0];
      const paid = ["ACTIVE", "CANCELED"].includes(overview.status);
      if (paid) {
        const summary = page.getByRole("region", { name: "тариф и стоимость" });
        if (
          (await summary.locator("time").getAttribute("datetime")) !==
          overview.paid_until
        )
          throw new Error("Native paid deadline differs from recorded backend");
        if (await page.locator(".plan-comparison").count())
          throw new Error(
            "Paid overview still renders the separate offer card",
          );
        const code = overview.new_contract_required
          ? "RUB"
          : (overview.current_price?.currency ?? "USD");
        const price = overview.new_contract_required
          ? offer?.prices[code]
          : overview.current_price;
        const actual = await summary
          .locator(".subscription-facts dd")
          .first()
          .innerText();
        if (price) {
          const formatted = new Intl.NumberFormat("ru-RU", {
            style: "currency",
            currency: code,
            minimumFractionDigits: price.amount_minor % 100 === 0 ? 0 : 2,
            maximumFractionDigits: 2,
          }).format(price.amount_minor / 100);
          if (
            !actual.replace(/\s/g, "").startsWith(formatted.replace(/\s/g, ""))
          )
            throw new Error(
              "Native contract price differs from recorded backend",
            );
        } else if (actual !== "сведения недоступны") {
          throw new Error("Native overview invented an unknown contract price");
        }
      } else if (offer) {
        for (const [code, label] of [
          ["RUB", "цена в рублях"],
          ["USD", "price in dollars"],
        ]) {
          if (code === "USD") await billingLanguage("en");
          const amount = offer.prices[code].amount_minor;
          const formatted = new Intl.NumberFormat(
            code === "RUB" ? "ru" : "en",
            {
              style: "currency",
              currency: code,
              minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
              maximumFractionDigits: 2,
            },
          ).format(amount / 100);
          const actual = await page
            .getByLabel(label)
            .locator("strong")
            .textContent();
          if (actual.replace(/\s/g, "") !== formatted.replace(/\s/g, ""))
            throw new Error("Native price differs from recorded backend");
          if (code === "USD") await billingLanguage("ru");
        }
      }
      if (scenario === "platinum")
        await page
          .getByText("тариф назначен вручную", { exact: true })
          .waitFor();
      const purchase = page.getByRole("button", {
        name: /^(купить|продлить подписку)$/,
      });
      // Focus after portal review can refresh the overview and briefly render
      // a disabled fallback CTA. Assert the recorded plan, not that transient DOM.
      await purchase.click();
      if (scenario === "active-unknown")
        await page.getByText("сведения недоступны", { exact: true }).waitFor();
      if (await page.getByRole("dialog").count())
        throw new Error("Read-only overview opened checkout");
      await screenshot(`05g-billing-backend-${scenario}`);
    }
    const evidence = await (
      await fetch("http://127.0.0.1:8000/ui-review/billing-readonly-evidence")
    ).json();
    if (evidence.operation_attempts !== 0)
      throw new Error("Read-only overview attempted a payment operation");
  }
  await page.getByRole("link", { name: "← настройки", exact: true }).click();
  await page.getByRole("heading", { name: "настройки", exact: true }).waitFor();
  await page.getByRole("link", { name: "главная", exact: true }).click();
  await page.locator(".location-trigger").waitFor();
  await page.waitForFunction(() => {
    const location = document.querySelector(".location-trigger");
    return location?.textContent.includes("Германия");
  });
  await page.getByRole("link", { name: "настройки", exact: true }).click();
  await page.getByRole("link", { name: /устройства/ }).click();
  const settingsNav = page
    .getByRole("navigation")
    .getByRole("link", { name: "настройки", exact: true });
  if ((await settingsNav.getAttribute("aria-current")) !== "page")
    throw new Error("Settings must stay active on devices");
  await page
    .getByRole("heading", { name: "Windows device", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Android phone", exact: true })
    .waitFor();
  const devicesPage = page.locator(".devices-page");
  if ((await devicesPage.locator(".eyebrow").count()) !== 0)
    throw new Error("Devices must not have an account eyebrow");
  if ((await devicesPage.locator(".devices-limit br").count()) !== 1)
    throw new Error("Device instructions must have a sentence break");
  if ((await devicesPage.locator(".device-identity").count()) !== 2)
    throw new Error("Each device needs a stable identifier");
  if ((await devicesPage.locator(".device-dates time").count()) !== 3)
    throw new Error(
      "Registration and optional login timestamps must be separate",
    );
  await devicesPage
    .getByText("последний вход: нет данных", { exact: false })
    .waitFor();
  await screenshot("06-devices");
  await devicesPage.locator(".device-open").last().click();
  await devicesPage.getByRole("checkbox", { name: "YouTube" }).waitFor();
  if (
    !(await devicesPage.getByRole("checkbox", { name: "YouTube" }).isChecked())
  )
    throw new Error("Missing selected remote service");
  await screenshot("06a-device-settings");
  await devicesPage.locator(".device-tools button").first().click();
  // Expand only the loopback fixture; preserve the original recorded responses above.
  await fetch("http://127.0.0.1:8000/ui-review/devices", {
    method: "POST",
    body: JSON.stringify({ long_list: true }),
  });
  await page.getByRole("link", { name: "← настройки", exact: true }).click();
  await page.getByRole("link", { name: /устройства/ }).click();
  await page
    .getByRole("heading", { name: "Review device 2", exact: true })
    .waitFor();
  await page.locator("main").evaluate((node) => {
    node.scrollTop = 0;
  });
  await page.locator(".device-card").first().hover();
  await page.mouse.wheel(0, 800);
  await page.waitForFunction(
    () => document.querySelector("main").scrollTop > 40,
  );
  await page.waitForFunction(() => {
    const main = document.querySelector("main").getBoundingClientRect();
    const last = document
      .querySelector(".device-card:last-child")
      .getBoundingClientRect();
    return last.bottom <= main.bottom + 1;
  });
  await screenshot("06b-devices-mouse-wheel-bottom");
  await page.mouse.wheel(0, -1600);
  await page.waitForFunction(
    () => document.querySelector("main").scrollTop === 0,
  );
  await fetch("http://127.0.0.1:8000/ui-review/devices", {
    method: "POST",
    body: JSON.stringify({ long_list: false }),
  });
  await page.getByRole("link", { name: "← настройки", exact: true }).click();
  await page.getByRole("link", { name: /устройства/ }).click();
  await page
    .getByRole("button", { name: "отозвать доступ", exact: true })
    .click();
  await page.getByRole("alertdialog").waitFor();
  await screenshot("07-device-confirmation");
  if (deviceEvidence) {
    await page
      .getByRole("button", { name: "да, отозвать", exact: true })
      .click();
    await devicesPage
      .getByRole("heading", { name: "Android phone", exact: true })
      .waitFor({ state: "hidden" });
    if (await devicesPage.getByText("отозвано", { exact: true }).count())
      throw new Error("Revoked device is still listed");
    await screenshot("07b-device-revoked");
  } else {
    await page.getByRole("button", { name: "отмена", exact: true }).click();
  }

  await page
    .getByRole("navigation")
    .getByRole("link", { name: "о приложении", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "о приложении", exact: true })
    .waitFor();
  await page
    .locator(".about-versions > div")
    .filter({ has: page.locator("dt", { hasText: /^frontend$/ }) })
    .getByText(frontendVersion, { exact: true })
    .waitFor();
  await page.locator(".about-sections").evaluate((node) => {
    const cards = [...node.children].map((card) =>
      card.getBoundingClientRect(),
    );
    if (
      Math.abs(cards[0].height - cards[1].height) > 1 ||
      Math.abs(cards[0].width - cards[1].width) > 1
    )
      throw Error("FAQ and support cards must have equal dimensions");
  });
  await screenshot("08-about");
  await page.locator(".telegram-card").scrollIntoViewIfNeeded();
  await page.getByText("@prettylisavpn", { exact: true }).waitFor();
  await screenshot("08-about-telegram");
  const about = page.locator(".about-page");
  if ((await about.locator(".eyebrow").count()) !== 0)
    throw new Error("About must not have an application eyebrow");
  if ((await about.getByText("окружение", { exact: true }).count()) !== 0)
    throw new Error("About must not expose the environment");
  await about.getByText("frontend", { exact: true }).waitFor();
  await about.getByText("backend", { exact: true }).waitFor();
  await about.getByRole("heading", { name: "FAQ", exact: true }).waitFor();
  const faq = about.getByRole("region", { name: "FAQ", exact: true });
  const faqStyle = await faq.getByRole("combobox").evaluate((select) => ({
    border: parseFloat(getComputedStyle(select).borderTopWidth),
    headingCase: getComputedStyle(document.getElementById("faq-title"))
      .textTransform,
  }));
  if (faqStyle.border < 2 || faqStyle.headingCase !== "none")
    throw new Error(
      "FAQ must preserve uppercase heading and framed question selection",
    );
  await faq.getByRole("combobox", { name: "вопрос" }).selectOption("1");
  await faq.getByText(/00:00 UTC/).waitFor();
  await screenshot("08-about-faq-free");
  await faq.getByRole("combobox", { name: "вопрос" }).selectOption("7");
  await faq.getByText(/три основных режима/).waitFor();
  await faq
    .getByText(/для двух выборочных режимов сохраняются отдельные списки/)
    .waitFor();
  await screenshot("08-about-faq-split");
  await faq.locator(".faq-answer").evaluate((node) => {
    if (getComputedStyle(node).overflowY !== "auto")
      throw new Error("Long FAQ answer must scroll within its card");
    node.scrollTop = node.scrollHeight;
  });
  await screenshot("08-about-faq-split-bottom");
  await faq.getByRole("combobox", { name: "вопрос" }).selectOption("2");
  await faq.getByText(/♾️ VPN без/).waitFor();
  if (
    (await faq
      .getByRole("combobox")
      .evaluate((node) => getComputedStyle(node).textTransform)) !== "none"
  )
    throw new Error("PREMIUM must retain uppercase");
  await screenshot("08-about-faq-premium");
  await faq.getByRole("combobox", { name: "вопрос" }).selectOption("4");
  await faq.getByText(/^3\. в расширенных/).waitFor();
  await screenshot("08-about-faq-troubleshoot");
  await faq.getByRole("button", { name: "поддержку", exact: true }).click();
  await page.getByRole("dialog", { name: "помощь и поддержка" }).waitFor();
  await page
    .getByRole("button", { name: "закрыть обращение", exact: true })
    .click();
  await about
    .getByText("inspired by love of my life, Lisa", { exact: true })
    .waitFor();
  await about.getByRole("button", { name: "написать в поддержку" }).click();
  const support = page.getByRole("dialog", { name: "помощь и поддержка" });
  await support.waitFor();
  await screenshot("08a-support-empty");
  await support
    .getByRole("textbox", { name: "тема", exact: true })
    .fill("не удаётся подключиться");
  await support
    .getByRole("textbox", { name: "описание проблемы", exact: true })
    .fill("после выбора страны подключение прерывается. помогите разобраться.");
  await support
    .getByRole("textbox", { name: "email для ответа", exact: true })
    .fill(accountEmail);
  await support
    .locator('input[type="file"]')
    .setInputFiles(path.join(output, "08-about.png"));
  await support.getByText("08-about.png", { exact: true }).waitFor();
  if (
    await support
      .getByRole("button", { name: "отправить", exact: true })
      .isDisabled()
  )
    throw new Error("Configured support sender must allow submission");
  await screenshot("08b-support-filled");
  await support.getByText("что будет приложено", { exact: true }).click();
  const technical = await support.locator("pre").innerText();
  const diagnostics = JSON.parse(technical);
  if (
    diagnostics.schema_version !== 4 ||
    diagnostics.platform !== "WINDOWS" ||
    !Array.isArray(diagnostics.logs?.events) ||
    diagnostics.logs.events.length > 100
  )
    throw new Error("Support must preview the bounded Windows v4 journal");
  if (
    !technical.includes('"frontend_version"') ||
    technical.includes('"accessToken"') ||
    technical.includes('"private_key"')
  )
    throw new Error("Support diagnostics must use a safe whitelist");
  await screenshot("08c-support-diagnostics");
  if (!diagnostics.connection_statistics?.length)
    throw Error("Statistics must be part of the attached diagnostic preview");
  if (
    /session_id|attempt_id|accessToken|private_key/.test(
      JSON.stringify(diagnostics.connection_statistics),
    )
  )
    throw Error("Identifying fields in connection statistics");
  await support
    .getByRole("button", { name: "Скопировать всё", exact: true })
    .click();
  await support.getByText("Скопировано", { exact: true }).waitFor();
  const clipboard = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-STA",
      "-Command",
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-Clipboard -Raw",
    ],
    { encoding: "utf8", timeout: 10000 },
  );
  if (clipboard.status !== 0) throw Error("Clipboard verification failed");
  require("node:assert/strict").deepEqual(
    JSON.parse(clipboard.stdout),
    diagnostics,
  );
  fs.writeFileSync(
    path.join(output, "copied-diagnostics.json"),
    clipboard.stdout,
  );
  await support
    .getByRole("button", { name: "Очистить статистику", exact: true })
    .click();
  if (
    !(await support
      .getByRole("button", { name: "Очистить статистику", exact: true })
      .isDisabled())
  )
    throw Error("Statistics clear failed");
  await support.getByText("что будет приложено", { exact: true }).click();
  await support.getByRole("button", { name: "отправить", exact: true }).click();
  await support.getByRole("alert").waitFor();
  await screenshot("08d-support-network-retry");
  await support.getByRole("button", { name: "отправить", exact: true }).click();
  await support
    .getByRole("heading", { name: "обращение принято", exact: true })
    .waitFor();
  await screenshot("08e-support-accepted");
  await support
    .getByRole("button", { name: "проверить статус", exact: true })
    .click();
  await support
    .getByText("почтовый сервер принял письмо", { exact: true })
    .waitFor();
  await screenshot("08f-support-status");
  const supportEvidence = await (
    await fetch("http://127.0.0.1:8000/ui-review/support-evidence")
  ).json();
  if (supportEvidence.requests !== 1 || supportEvidence.post_attempts !== 1)
    throw new Error(
      "Lost support response must recover without another ticket",
    );
  await page.keyboard.press("Escape");
  await support.waitFor({ state: "detached" });
  await about.getByRole("button", { name: "написать в поддержку" }).click();
  if (
    (await support
      .getByRole("textbox", { name: "тема", exact: true })
      .inputValue()) !== ""
  )
    throw new Error("Support draft must not survive closing");
  await support.getByRole("button", { name: "закрыть обращение" }).click();
  // Real WebView2/native window screenshots for every application language.
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "главная", exact: true })
    .click();
  await page.locator(".location-trigger").waitFor();
  await page.locator(".language-trigger").click();
  const languageOrder = await page
    .locator(".language-menu [data-language]")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-language")),
    );
  if (
    JSON.stringify(languageOrder) !==
    JSON.stringify(["zh", "en", "fr", "de", "ru", "es"])
  )
    throw new Error("Language order must use English names");
  await screenshot("12-language-menu");
  await page.keyboard.press("Escape");
  for (const locale of ["en", "zh", "es", "de", "fr", "ru"]) {
    await page.locator(".language-trigger").click();
    await page.locator(`[data-language="${locale}"]`).click();
    await page.waitForFunction(
      (language) => document.documentElement.lang === language,
      locale,
    );
    await screenshot("13-home-" + locale);
    const localizedConnect = {
      ru: "Подключить",
      en: "Connect",
      zh: "连接",
      es: "Conectar",
      de: "Verbinden",
      fr: "Connecter",
    };
    await page
      .getByRole("button", { name: localizedConnect[locale], exact: true })
      .waitFor();
    if (
      locale !== "ru" &&
      (await page
        .locator(".traffic-mode")
        .innerText()
        .then((text) => /[А-Яа-яЁё]/.test(text)))
    )
      throw new Error("Untranslated traffic controls: " + locale);
  }
  await page.locator(".language-trigger").click();
  await page.locator('[data-language="en"]').click();
  await page.reload();
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page
    .getByRole("heading", { name: "PrettyLisaVPN", exact: true })
    .waitFor();
  await screenshot("14-home-en-restored");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "about", exact: true })
    .click();
  await page.getByRole("heading", { name: "about", exact: true }).waitFor();
  await screenshot("15-about-en");
  await page
    .getByRole("button", { name: "contact support", exact: true })
    .click();
  await screenshot("16-support-en");
  await page.keyboard.press("Escape");
  await page.locator(".language-trigger").click();
  await page.locator('[data-language="ru"]').click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "настройки", exact: true })
    .click();
  await page.getByRole("button", { name: /выйти/ }).click();
  await page.getByRole("heading", { name: "вход по email" }).waitFor();
  await screenshot("09-after-logout");
  await page
    .getByRole("button", { name: /попробовать без регистрации/ })
    .click();
  await page.getByText("гость на этом устройстве", { exact: true }).waitFor();
  await screenshot("17-demo-home");
  await page.getByRole("link", { name: "улучшить", exact: true }).click();
  await page.getByRole("region", { name: "PREMIUM", exact: true }).waitFor();
  await screenshot("18-demo-subscription");
  await page.locator(".plan-secondary-grid").scrollIntoViewIfNeeded();
  await page.getByText("после регистрации", { exact: true }).waitFor();
  await page.getByText("без регистрации", { exact: true }).waitFor();
  await screenshot("18b-plan-registration");
  await openWebsitePayment();
  await page.getByRole("heading", { name: "подписка", exact: true }).waitFor();
  await screenshot("19-demo-purchase-website");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "главная", exact: true })
    .click();
  await page.getByText("гость на этом устройстве", { exact: true }).waitFor();
  await fetch("http://127.0.0.1:8000/ui-review/devices", {
    method: "POST",
    body: JSON.stringify({ allow_current_revoke: true }),
  });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "настройки", exact: true })
    .click();
  await page.getByRole("link", { name: /устройства/ }).click();
  await page
    .getByRole("button", { name: "выйти на этом устройстве", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Выйти на этом устройстве?" })
    .waitFor();
  await screenshot("20-current-device-signout");
  await page.getByRole("button", { name: "отмена", exact: true }).click();
  await page
    .getByRole("button", { name: "выйти на этом устройстве", exact: true })
    .click();
  await page.getByRole("button", { name: "да, выйти", exact: true }).click();
  await page.getByRole("heading", { name: "вход по email" }).waitFor();
  if (
    !(await (await fetch("http://127.0.0.1:8000/ui-review/devices")).json())
      .current_revoked
  )
    throw Error("Current device was not revoked through the API");
  await screenshot("21-current-device-signed-out");
  await fetch("http://127.0.0.1:8000/ui-review/device-limit", {
    method: "POST",
    body: JSON.stringify({ enabled: true }),
  });
  await page.getByLabel("Email", { exact: true }).fill(accountEmail);
  await page.getByRole("button", { name: "продолжить", exact: true }).click();
  await page.getByLabel("Шестизначный код", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "подтвердить", exact: true }).click();
  await page.getByText("достигнут лимит устройств", { exact: true }).waitFor();
  if (await page.locator(".device-limit-features button").first().isEnabled())
    throw Error("Pending VPN control enabled");
  await screenshot("22-device-limit-cabinet");
  await page
    .getByRole("link", { name: "управлять устройствами", exact: true })
    .click();
  await page.getByText("ожидает свободного места", { exact: true }).waitFor();
  await screenshot("23-device-limit-devices");
  const restricted = await (
    await fetch("http://127.0.0.1:8000/ui-review/device-limit")
  ).json();
  if (restricted.private_attempts.length)
    throw Error("Pending cabinet requested private features");
  await page
    .locator(".device-card")
    .filter({
      has: page.getByRole("heading", { name: "Limit device 1", exact: true }),
    })
    .getByRole("button")
    .click();
  await page.getByRole("button", { name: "да, отозвать", exact: true }).click();
  await page.locator(".device-limit-banner").waitFor({ state: "hidden" });
  await screenshot("24-device-limit-unlocked");
  if (
    !(
      await (await fetch("http://127.0.0.1:8000/ui-review/device-limit")).json()
    ).activated
  )
    throw Error("Pending device was not activated");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "настройки", exact: true })
    .click();
  await page.getByRole("button", { name: /выйти/ }).click();
  await page.getByRole("heading", { name: "вход по email" }).waitFor();
  await fetch("http://127.0.0.1:8000/ui-review/device-limit", {
    method: "POST",
    body: JSON.stringify({ enabled: false }),
  });
  nativeWindow("VerifyFixed", "10-login-fixed");
  await page.getByRole("button", { name: "Свернуть", exact: true }).click();
  await delay(300);
  nativeWindow("VerifyMinimized", "unused");
  nativeWindow("Restore", "11-login-after-minimize");
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  for (let attempt = 0; attempt < 50 && app.exitCode === null; attempt++) {
    await delay(100);
  }
  if (app.exitCode === null)
    throw new Error("Native Close did not exit the app");
  fs.writeFileSync(
    path.join(output, "capture-result.json"),
    JSON.stringify(
      {
        status: "passed",
        nativeWindows: true,
        nativeWindowChrome: true,
        windowControlsVerified: [
          "custom minimize",
          "restore",
          "custom close",
          "fixed size",
          "native rounded region",
        ],
        loginAppearanceVerified: true,
        authNavigationDisabledVerified: true,
        iconNavigationVerified: true,
        settingsDevicesAndLogoutVerified: true,
        devicesMouseWheelVerified: true,
        currentDeviceRevocationAndLoginVerified: true,
        methodResetConfirmationVerified: true,
        subscriptionBillingUiVerified: true,
        paymentChoiceVerified: true,
        aboutSupportUiVerified: true,
        accountMessagesUiVerified: true,
        realAccountMessageSyncTested: false,
        supportEmailDeliveryTested: false,
        realPaymentsTested: false,
        backendReleaseCoreVerified: true,
        recordedDeviceBackendEvidence: deviceEvidence,
        recordedBillingBackendEvidence: billingEvidence,
        readonlyBillingBackendVerified: Boolean(billingEvidence),
        liveAccountAccessed: false,
        fontFamily: "Rubik",
        fontWeightsVerified: [400, 600, 700],
        syntheticApi: true,
        vpnTested: false,
        injectedVpnFixture: true,
        connectionExecutorWithFixturesVerified: true,
        placeholderFallbackAndCancellationVerified: true,
        trafficModeUiVerified: true,
        screenshots: fs
          .readdirSync(output)
          .filter((name) => name.endsWith(".png")),
      },
      null,
      2,
    ),
  );
  // Transport only synthetic fixture screenshots through the GitHub connector.
  for (const name of fs
    .readdirSync(output)
    .filter(
      (file) => file.endsWith(".png") && !file.endsWith("-content.png"),
    )) {
    console.log(
      "UI_SCREENSHOT " +
        JSON.stringify({
          name,
          base64: fs.readFileSync(path.join(output, name)).toString("base64"),
        }),
    );
  }
}

main()
  .catch(async (error) => {
    console.error(error);
    if (page) {
      console.error(
        "SYNTHETIC_UI_FAILURE " +
          (await page
            .locator("body")
            .innerText()
            .catch(() => "unavailable")),
      );
      try {
        nativeWindow("Capture", "failure");
      } catch {
        // Keep the raw WebView capture even when native capture fails.
      }
      await page
        .screenshot({ path: path.join(output, "failure-content.png") })
        .catch(() => {});
      fs.writeFileSync(
        path.join(output, "failure-page.txt"),
        await page
          .locator("body")
          .innerText()
          .catch(() => ""),
      );
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) await browser.close().catch(() => {});
    for (const child of [app, api]) {
      if (child?.pid)
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          timeout: 5000,
          stdio: "ignore",
        });
    }
    fs.closeSync(log);
    try {
      fs.rmSync(webviewProfile, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 500,
      });
    } catch {
      // Windows may retain a WebView2 handle after the application exits.
      // This isolated temporary directory is never part of the artifact.
      console.warn(
        "Temporary WebView2 profile cleanup deferred to the runner.",
      );
    }
  });
