import { chromium, expect } from "@playwright/test";
import { readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const extension = path.resolve("dist");
const { backend, version } = JSON.parse(
  await readFile("dist/build-identity.json", "utf8"),
);
const profile = await mkdtemp(path.join(tmpdir(), "pl-messages-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  viewport: { width: 480, height: 600 },
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
  ],
});
const id = "11111111-1111-4111-8111-111111111111";
const titles = {
  ru: "Проверка сообщения",
  en: "Message test",
  de: "Nachrichtentest",
  fr: "Test de message",
  es: "Prueba de mensaje",
  zh: "消息测试",
};
let mode = "REQUIRE_LINK",
  revision = 1,
  ack = false,
  failAck = false,
  withdrawn = false,
  expired = false,
  listFailure = false;
let reads = 0,
  acknowledgements = 0,
  limited = false,
  demo = false;
const targets = [];
const errors = [];
context.on("page", (page) =>
  page.on("pageerror", (error) => errors.push(error.message)),
);
await mkdir("review/messages", { recursive: true });
try {
  await context.route("https://prettylisavpn.com/message-test", (route) =>
    route.fulfill({ body: "Fixture link destination" }),
  );
  await context.route(`${backend}/**`, async (route) => {
    const url = new URL(route.request().url()),
      p = url.pathname;
    let value = {};
    if (p === "/version") value = { application_version: "fixture" };
    else if (p === "/auth/verify-otp")
      value = {
        session_id: id,
        access_token: "fixture",
        refresh_token: "fixture",
        user: { id },
        device: { id, status: limited ? "PENDING" : "ACTIVE" },
      };
    else if (p === "/me")
      value = {
        id,
        email: demo ? null : "fixture@example.com",
        plan: demo ? "DEMO" : "FREE",
        active_device_count: 1,
        device_limit_reached: limited,
      };
    else if (p === "/vpn/countries")
      value = { autopilot: { available: true }, countries: [] };
    else if (p === "/vpn/sessions/current") value = null;
    else if (p === "/messages") {
      reads++;
      assert.equal(url.searchParams.get("platform"), "CHROME_EXTENSION");
      assert.equal(url.searchParams.get("app_version"), version);
      assert.equal(route.request().headers().authorization, "Bearer fixture");
      if (listFailure) return route.fulfill({ status: 503, json: {} });
      const locale = url.searchParams.get("locale");
      value = {
        schema_version: 2,
        messages:
          withdrawn || ack
            ? []
            : [
                {
                  id,
                  revision,
                  kind: "announcement",
                  title: titles[locale],
                  blocks: [
                    {
                      type: "paragraph",
                      text: "PrettyLisaVPN\n<em>plain text</em>",
                    },
                    { type: "list", items: ["First", "Second"] },
                  ],
                  fallback_text: "fallback",
                  dismissal_mode: mode,
                  dismiss_label: "Close fixture",
                  links: [
                    {
                      label: "Open fixture",
                      url: "https://prettylisavpn.com/message-test",
                    },
                  ],
                  primary_action:
                    mode === "ONCE"
                      ? { type: "OPEN_SETTINGS", label: "Settings fixture" }
                      : null,
                  expires_at: expired
                    ? new Date(Date.now() + 1500).toISOString()
                    : null,
                },
              ],
      };
    } else if (p.endsWith("/actions")) {
      const event = route.request().postDataJSON();
      assert.deepEqual(Object.keys(event).sort(), ["kind", "revision"]);
      assert.equal(event.revision, revision);
      assert.ok(["LINK", "PRIMARY"].includes(event.kind));
      targets.push(event.kind);
      value = { id, revision, acted: true };
    } else if (p.endsWith("/acknowledgements")) {
      acknowledgements++;
      assert.equal(mode, "ONCE");
      assert.deepEqual(route.request().postDataJSON(), { revision });
      if (failAck) return route.fulfill({ status: 503, json: {} });
      ack = true;
      value = { id, revision, acknowledged: true };
    }
    await route.fulfill({ json: value });
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    chrome.runtime.connectNative = () => {
      let listener;
      return {
        onMessage: {
          addListener: (fn) => {
            listener = fn;
          },
        },
        onDisconnect: { addListener: () => {} },
        disconnect: () => {},
        postMessage: (message) =>
          globalThis.setTimeout(
            () =>
              listener({
                id: message.id,
                status: ["hello", "hello_v2", "identity"].includes(
                  message.action,
                )
                  ? "OK"
                  : "DOWN",
                version: "1.3.1",
                installation: message.seed,
              }),
            0,
          ),
      };
    };
  });
  const page = await context.newPage();
  await page.goto(
    `chrome-extension://${new URL(worker.url()).host}/popup.html`,
  );
  const send = (type, fields = {}) =>
    page.evaluate(
      async (data) => {
        const result = await chrome.runtime.sendMessage(data);
        if (!result.ok) throw Error(result.code);
        return result.value;
      },
      { type, ...fields },
    );
  await send("checkComponent");
  await send("login", { email: "fixture@example.com", code: "123456" });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (const [locale, title] of Object.entries(titles)) {
    await page.evaluate(
      (locale) => chrome.storage.local.set({ language: locale }),
      locale,
    );
    await page.reload();
    await expect(dialog).toHaveAccessibleName(title);
    await expect(
      dialog.getByRole("button", { name: "Close fixture" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: `review/messages/required-${locale}.png` });
  }
  await dialog.getByRole("button", { name: "Open fixture" }).click();
  await expect(
    dialog.getByRole("button", { name: "Close fixture" }),
  ).toBeEnabled();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close fixture" }).click();
  await expect(dialog).toBeHidden();
  assert.equal(acknowledgements, 0);
  assert.deepEqual(targets, ["LINK"]);
  await page.reload();
  await expect(
    dialog.getByRole("button", { name: "Close fixture" }),
  ).toBeDisabled();
  listFailure = true;
  await page.waitForTimeout(31000);
  await expect(dialog).toBeVisible();
  listFailure = false;
  withdrawn = true;
  await expect(dialog).toBeHidden({ timeout: 35000 });
  withdrawn = false;
  mode = "NEXT_VISIT";
  await page.reload();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(dialog).toBeVisible();
  assert.equal(acknowledgements, 0);
  mode = "ONCE";
  failAck = true;
  await page.reload();
  await expect(
    dialog.getByRole("button", { name: "Settings fixture" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Settings fixture" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await page.screenshot({ path: "review/messages/ack-error.png" });
  failAck = false;
  await dialog.getByRole("button", { name: "Settings fixture" }).click();
  await expect(dialog).toBeHidden();
  assert.equal(ack, true);
  assert.deepEqual(targets, ["LINK", "PRIMARY", "PRIMARY"]);
  await page.reload();
  await expect(page.locator("header")).toBeVisible();
  await page.waitForTimeout(700);
  await expect(dialog).toBeHidden();
  ack = false;
  revision++;
  expired = true;
  await page.reload();
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeHidden({ timeout: 5000 });
  expired = false;
  limited = true;
  await send("refresh");
  const before = reads;
  await page.reload();
  await page.waitForTimeout(2000);
  assert.equal(reads, before, "pending device must not request messages");
  limited = false;
  demo = true;
  await send("refresh");
  await page.reload();
  await page.waitForTimeout(2000);
  assert.equal(reads, before, "DEMO must not request messages");
  assert.deepEqual(errors, []);
  console.log(
    "Installed message review passed: six locales, required/link/Escape/reopen, offline retention, withdrawal, repeat, ACK retry/navigation, revision/expiry, pending/DEMO.",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
