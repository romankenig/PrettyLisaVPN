import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = await mkdtemp(path.join(tmpdir(), "pl-setup-ui-"));
const extension = path.join(root, "extension");
await cp(path.resolve("dist"), extension, {
  recursive: true,
  filter: (p) =>
    !/(?:^|[\\/])(native|connect)(?:[\\/]|$)/.test(p) &&
    !p.endsWith(".exe") &&
    !p.endsWith(".tar.gz"),
});
const manifest = JSON.parse(
  await readFile(path.join(extension, "manifest.json"), "utf8"),
);
// Non-official fixture origin cannot reach a developer's real native host.
delete manifest.key;
await writeFile(
  path.join(extension, "manifest.json"),
  JSON.stringify(manifest),
);
const context = await chromium.launchPersistentContext(
  path.join(root, "profile"),
  {
    channel: "chromium",
    headless: true,
    viewport: { width: 480, height: 600 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  },
);
try {
  const connect = Object.fromEntries(
    [
      "windows.exe",
      "macos.pkg",
      "linux-amd64.deb",
      "linux-amd64.rpm",
      "linux-arm64.deb",
      "linux-arm64.rpm",
    ].map((suffix) => {
      const key = suffix.replace(/\.(exe|pkg)$/, "").replaceAll(/[.-]/g, "_");
      return [
        key,
        {
          url: "/downloads/chrome-connect-" + suffix,
          sha256: "a".repeat(64),
          bytes: 42,
          signing: "unsigned",
        },
      ];
    }),
  );
  await context.route("https://**/*", (route) =>
    route.fulfill({ json: { clients: { chrome: { connect } } } }),
  );
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  // This compact acceptance matches the Windows setup requested by the owner.
  // Keep it deterministic on Linux CI, where the real UI offers two packages.
  await page.addInitScript(() => {
    chrome.runtime.getPlatformInfo = async () => ({
      os: "win",
      arch: "x86-64",
      nacl_arch: "x86-64",
    });
  });
  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.locator(".connection-setup").waitFor();
  await mkdir("review", { recursive: true });
  for (const language of ["ru", "en", "de", "fr", "es", "zh"]) {
    await page.evaluate(
      (language) => chrome.storage.local.set({ language }),
      language,
    );
    await page.reload();
    await page
      .locator(".language-trigger")
      .filter({ hasText: language })
      .waitFor();
    await page.locator(".setup-download").first().waitFor();
    assert.equal(await page.locator('input[type="email"]').count(), 0);
    assert.equal(await page.locator(".error").count(), 0);
    const retry = page.locator(".connection-setup button.secondary").last();
    const bounds = await retry.boundingBox();
    assert.ok(
      bounds && bounds.y + bounds.height <= 600,
      `${language}: retry visible without scrolling`,
    );
    await page.screenshot({ path: `review/setup-${language}.png` });
  }
  await page.setViewportSize({ width: 480, height: 600 });
  assert.equal(
    await page.evaluate(() => globalThis.document.body.scrollWidth > 480),
    false,
  );
  await page.screenshot({ path: "review/setup-compact.png" });
} finally {
  await context.close();
}
