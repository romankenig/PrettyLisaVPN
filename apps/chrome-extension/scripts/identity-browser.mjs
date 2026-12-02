import process from "node:process";
import { chromium } from "@playwright/test";
import { cp, mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";

// One isolated Chrome profile, two unpacked folders, no native host or account.
const root = await mkdtemp(path.join(tmpdir(), "pl-chrome-identity-"));
const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
const id = createHash("sha256")
  .update(Buffer.from(manifest.key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const seed = "11111111-1111-4111-8111-111111111111";
for (const folder of ["first", "updated-in-another-folder"]) {
  const extension = path.join(root, folder);
  await mkdir(extension);
  await cp("dist", extension, {
    recursive: true,
    filter: (source) =>
      !source.includes(`${path.sep}native`) &&
      !source.endsWith("managed-source.tar.gz"),
  });
  const context = await chromium.launchPersistentContext(
    path.join(root, "profile"),
    {
      channel: "chromium",
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !["appdata", "localappdata"].includes(key.toLowerCase()),
          ),
        ),
        APPDATA: path.join(root, "isolated-appdata"),
        LOCALAPPDATA: path.join(root, "isolated-localappdata"),
      },
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    },
  );
  try {
    await context.route("https://**/*", (route) =>
      route.fulfill({ json: { application_version: "1.4.0-test" } }),
    );
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/popup.html`);
    assert.equal(await page.evaluate(() => chrome.runtime.id), id);
    if (folder === "first") {
      await page.evaluate(async (seed) => {
        await chrome.runtime.sendMessage({ type: "snapshot" });
        await chrome.storage.local.set({
          installation: seed,
          method: "https_proxy",
        });
      }, seed);
    } else {
      assert.deepEqual(
        await page.evaluate(() =>
          chrome.storage.local.get(["installation", "method"]),
        ),
        {
          installation: seed,
          method: "https_proxy",
        },
      );
    }
  } finally {
    await context.close();
  }
}
console.log(
  "Unpacked folder upgrade retained extension ID and installation identity without native host.",
);
