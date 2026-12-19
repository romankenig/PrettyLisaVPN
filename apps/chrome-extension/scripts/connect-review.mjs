import process from "node:process";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

// Installs the current artifact only on disposable CI machines. All HTTP is
// intercepted; these checks prove onboarding/registration, not live VPN egress.
if (process.env.GITHUB_ACTIONS !== "true")
  throw Error("Disposable CI runner required");
const root = await mkdtemp(path.join(tmpdir(), "pl-connect-review-"));
const env = {
  ...process.env,
  HOME: path.join(root, "home"),
  XDG_CONFIG_HOME: path.join(root, "config"),
  APPDATA: path.join(root, "appdata"),
  LOCALAPPDATA: path.join(root, "localappdata"),
};
for (const name of ["HOME", "XDG_CONFIG_HOME", "APPDATA", "LOCALAPPDATA"])
  await mkdir(env[name], { recursive: true });
const dist = path.resolve("dist");
const keys = JSON.parse(await readFile("extension-keys.json", "utf8"));
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const contexts = [];
let canonical;
try {
  for (const channel of ["store", "test", "production"]) {
    const extension = path.join(root, channel);
    await cp(dist, extension, {
      recursive: true,
      filter: (p) =>
        !/(?:^|[\\/])(native|connect)(?:[\\/]|$)/.test(p) &&
        !p.endsWith(".exe") &&
        !p.endsWith(".tar.gz"),
    });
    const manifest = JSON.parse(
      await readFile(path.join(extension, "manifest.json"), "utf8"),
    );
    manifest.key = keys[channel];
    await writeFile(
      path.join(extension, "manifest.json"),
      JSON.stringify(manifest),
    );
    const context = await chromium.launchPersistentContext(
      path.join(root, "profile-" + channel),
      {
        channel: "chromium",
        env,
        headless: true,
        viewport: { width: 480, height: 600 },
        args: [
          `--disable-extensions-except=${extension}`,
          `--load-extension=${extension}`,
        ],
      },
    );
    contexts.push(context);
    let otpRequests = 0;
    await context.route("https://**/*", (route) => {
      if (route.request().url().includes("/auth/")) otpRequests++;
      return route.fulfill({ json: { application_version: "fixture" } });
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const id = new URL(worker.url()).host;
    if (channel === "store")
      assert.equal(id, "amejodlldbgjokgmhabbecdmmmhnjchm");
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/popup.html`);
    if (channel === "store") {
      await page.locator(".connection-setup").waitFor();
      assert.equal(await page.locator('input[type="email"]').count(), 0);
      assert.equal(otpRequests, 0);
      await mkdir("review", { recursive: true });
      await page.screenshot({ path: "review/connect-before.png" });
      if (process.platform === "win32") {
        execFileSync(
          path.join(dist, "connect/chrome-connect-windows.exe"),
          ["/S"],
          { env, windowsHide: true, timeout: 120000 },
        );
      } else if (process.platform === "darwin") {
        execFileSync(
          "sudo",
          [
            "installer",
            "-pkg",
            path.join(dist, "connect/chrome-connect-macos.pkg"),
            "-target",
            "/",
          ],
          { stdio: "pipe", timeout: 120000 },
        );
      } else {
        const arch = process.arch === "arm64" ? "arm64" : "amd64";
        execFileSync(
          "sudo",
          [
            "dpkg",
            "-i",
            path.join(dist, `connect/chrome-connect-linux-${arch}.deb`),
          ],
          { stdio: "pipe", timeout: 120000 },
        );
      }
    }
    // No page reload, worker restart or manually triggered component check.
    await page.locator('input[type="email"]').waitFor({ timeout: 30000 });
    assert.equal(otpRequests, 0);
    const state = await page.evaluate(async () => {
      const { installation, nativeIdentity } = await chrome.storage.local.get([
        "installation",
        "nativeIdentity",
      ]);
      const response = await chrome.runtime.sendMessage({ type: "snapshot" });
      return {
        installation,
        nativeIdentity,
        native: response.value.nativeAvailable,
      };
    });
    assert.equal(state.nativeIdentity, true);
    assert.equal(state.native, true);
    const installedVersion = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const port = chrome.runtime.connectNative("com.prettylisavpn.chrome");
          const timer = globalThis.setTimeout(() => {
            port.disconnect();
            reject(Error("hello timeout"));
          }, 10000);
          port.onMessage.addListener((message) => {
            globalThis.clearTimeout(timer);
            resolve(message);
            port.disconnect();
          });
          port.onDisconnect.addListener(() => {
            void chrome.runtime.lastError;
            globalThis.clearTimeout(timer);
            reject(Error("hello disconnected"));
          });
          port.postMessage({ id: 1, action: "hello_v2" });
        }),
    );
    assert.equal(installedVersion.status, "OK");
    // Store 1.3.2 only accepts known version strings, including 1.2.0.
    assert.equal(installedVersion.version, "1.2.0");
    assert.equal(installedVersion.protocol_version, 2);
    assert.equal(installedVersion.component_version, version);
    canonical ??= state.installation;
    assert.equal(state.installation, canonical);
    await page.screenshot({ path: `review/connect-ready-${channel}.png` });
  }
  await writeFile(
    "review/connect-installation.json",
    JSON.stringify(
      {
        version,
        os: process.platform,
        arch: process.arch,
        automaticContinuation: true,
        allOfficialOrigins: true,
        sharedIdentity: true,
        liveEgress: false,
      },
      null,
      2,
    ),
  );
} finally {
  for (const context of contexts) await context.close();
}
