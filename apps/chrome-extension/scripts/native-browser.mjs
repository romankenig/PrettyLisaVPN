import process from "node:process";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Real Windows Chrome -> Native Messaging -> authenticated local proxy.
// Isolated profiles/identity, no live account and no system routes are changed.
if (process.platform !== "win32") throw Error("Windows acceptance test");
const root = await mkdtemp(path.join(tmpdir(), "pl-chrome-native-"));
const registry =
  "HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.prettylisavpn.chrome";
const powershell = (code, env = process.env) =>
  execFileSync("powershell.exe", ["-NoProfile", "-Command", code], {
    encoding: "utf8",
    env,
    windowsHide: true,
  });
const previous = JSON.parse(
  powershell(
    `$item=Get-Item -LiteralPath '${registry}' -ErrorAction SilentlyContinue; if ($item) {ConvertTo-Json -InputObject $item.GetValue('')} else {'null'}`,
  ),
);
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !["appdata", "localappdata"].includes(key.toLowerCase()),
  ),
);
env.APPDATA = path.join(root, "identity");
env.LOCALAPPDATA = path.join(root, "installed");
await mkdir(env.APPDATA, { recursive: true });
await mkdir(env.LOCALAPPDATA, { recursive: true });
const contexts = [];
const pages = [];
const ids = [];
try {
  // An installed developer host must not claim the fixture identity before
  // the first profile is seeded. The original registration is restored below.
  if (previous !== null)
    powershell(
      `Set-Item -LiteralPath '${registry}' -Value '${path.join(root, "not-installed.json").replaceAll("'", "''")}'`,
    );
  for (const suffix of ["first", "another-folder", "production", "store"]) {
    const extension = path.join(root, suffix);
    await cp(path.resolve("dist"), extension, {
      recursive: true,
      filter: (source) =>
        !source.includes(`${path.sep}native`) &&
        !source.endsWith("managed-source.tar.gz"),
    });
    // Exercise both allowed origins even when dist is a production build.
    // The actual installed manifest is checked against unmodified dist below.
    const manifestPath = path.join(extension, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const keys = JSON.parse(await readFile("extension-keys.json", "utf8"));
    manifest.key =
      suffix === "store"
        ? keys.store
        : suffix === "production"
          ? keys.production
          : keys.test;
    await writeFile(manifestPath, JSON.stringify(manifest));
    const context = await chromium.launchPersistentContext(
      path.join(root, `profile-${suffix}`),
      {
        executablePath:
          process.env.CHROME_BINARY ??
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
        headless: true,
        ignoreDefaultArgs: ["--disable-extensions"],
        args: ["--enable-unsafe-extension-debugging"],
        env,
      },
    );
    contexts.push(context);
    // No credentials/emails/leases created. Initial account refresh is a fixture.
    await context.route("https://**/*", (route) =>
      route.fulfill({ json: { application_version: "1.4.0-test" } }),
    );
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send("Extensions.loadUnpacked", {
      path: extension,
    });
    ids.push(id);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/popup.html`);
    pages.push(page);
    // Simulate an existing unpacked installation before registering the host.
    // Otherwise init can legitimately seed a random ID before this fixture sets it.
    await page.evaluate(
      async (seed) => {
        await chrome.runtime.sendMessage({ type: "snapshot" });
        await chrome.runtime.sendMessage({ type: "refresh" });
        await chrome.storage.local.set({ installation: seed });
      },
      suffix === "first"
        ? "11111111-1111-4111-8111-111111111111"
        : "22222222-2222-4222-8222-222222222222",
    );
    await cdp.detach();
    execFileSync(path.resolve("dist/PrettyLisaVPN-Chrome-Setup.exe"), ["/S"], {
      env,
      windowsHide: true,
      stdio: "pipe",
      timeout: 120000,
    });
    const build = JSON.parse(
      await readFile("dist/build-identity.json", "utf8"),
    );
    const installed = path.join(
      env.LOCALAPPDATA,
      "PrettyLisaVPN",
      "ChromeExtension",
      build.backend.includes("api.test.") ? "Test" : "Production",
    );
    assert.deepEqual(
      JSON.parse(await readFile(path.join(installed, "manifest.json"), "utf8")),
      JSON.parse(await readFile("dist/manifest.json", "utf8")),
    );
    await assert.rejects(
      readFile(path.join(installed, "native", "bridge.tar.xz")),
    );
    // Seed the first profile before a second profile with the same stable
    // extension origin can reach the newly registered host during init.
    if (suffix === "first") {
      const seeded = await page.evaluate(() =>
        chrome.runtime.sendMessage({
          type: "selectMethod",
          method: "https_proxy",
        }),
      );
      assert.equal(seeded.value.nativeAvailable, true);
    }
  }
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[0], ids[2]);
  assert.equal(ids[3], "amejodlldbgjokgmhabbecdmmmhnjchm");
  for (const page of pages) {
    const result = await page.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({
        type: "selectMethod",
        method: "wireguard_relay",
      });
      const stored = await chrome.storage.local.get([
        "installation",
        "nativeIdentity",
      ]);
      return {
        ok: response.ok,
        available: response.value?.nativeAvailable,
        method: response.value?.method,
        ...stored,
      };
    });
    assert.deepEqual(result, {
      ok: true,
      available: true,
      method: "wireguard_relay",
      installation: "11111111-1111-4111-8111-111111111111",
      nativeIdentity: true,
    });
  }
  for (const page of pages)
    await page.evaluate(() => {
      const port = chrome.runtime.connectNative("com.prettylisavpn.chrome");
      let sequence = 0;
      const pending = new Map();
      port.onMessage.addListener((message) => {
        const item = pending.get(message.id);
        if (item) {
          globalThis.clearTimeout(item.timer);
          pending.delete(message.id);
          item.resolve(message);
        }
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        for (const item of pending.values()) {
          globalThis.clearTimeout(item.timer);
          item.reject(Error("native host disconnected"));
        }
        pending.clear();
      });
      globalThis.nativeRequest = (action, data = {}) =>
        new Promise((resolve, reject) => {
          const id = ++sequence;
          pending.set(id, {
            resolve,
            reject,
            timer: globalThis.setTimeout(
              () => reject(Error("native command timeout")),
              15000,
            ),
          });
          port.postMessage({ id, action, ...data });
        });
      globalThis.closeNative = () => port.disconnect();
    });
  const version = JSON.parse(await readFile("package.json", "utf8")).version;
  assert.equal(
    (await pages[0].evaluate(() => globalThis.nativeRequest("hello_v2")))
      .component_version,
    version,
  );
  const first = await pages[0].evaluate(() =>
    globalThis.nativeRequest("identity", {
      seed: "11111111-1111-4111-8111-111111111111",
    }),
  );
  const second = await pages[1].evaluate(() =>
    globalThis.nativeRequest("identity", {
      seed: "22222222-2222-4222-8222-222222222222",
    }),
  );
  assert.equal(first.status, "OK");
  assert.equal(first.installation, second.installation);
  const result = await pages[0].evaluate(async () => {
    const keys = await globalThis.nativeRequest("keys");
    if (keys.status !== "OK") throw Error("key generation failed");
    const response = await globalThis.nativeRequest("start", {
      deadline: Math.floor(Date.now() / 1000) + 60,
      profile: {
        version: 1,
        session: "11111111-1111-4111-8111-111111111111",
        country: "NL",
        method: "WIREGUARD",
        server: "8.8.8.8",
        port: 51820,
        secret: keys.private_key,
        public_key: keys.public_key,
        address: "172.30.1.2/32",
      },
    });
    // No data-plane requests: this test proves integration, not live egress.
    const status = await globalThis.nativeRequest("status");
    const stopped = await globalThis.nativeRequest("stop");
    globalThis.closeNative();
    return {
      start: response.status,
      scheme: response.proxy?.scheme,
      host: response.proxy?.host,
      status: status.status,
      stop: stopped.status,
    };
  });
  assert.deepEqual(result, {
    start: "RUNNING",
    scheme: "http",
    host: "127.0.0.1",
    status: "RUNNING",
    stop: "DOWN",
  });
  await pages[1].evaluate(() => globalThis.closeNative());
  await mkdir("review", { recursive: true });
  await writeFile(
    "review/native-browser.json",
    JSON.stringify(
      {
        version,
        chrome: contexts[0].browser().version(),
        identityAcrossFolders: true,
        testAndProductionOrigins: true,
        nativeMessaging: true,
        unifiedInstaller: true,
        loopback: true,
        stopped: true,
        liveEgress: false,
      },
      null,
      2,
    ),
  );
  console.log(
    "Native Messaging and identity across folders verified in installed Chrome",
  );
} finally {
  for (const context of contexts) await context.close();
  if (previous === null)
    powershell(
      `Remove-Item -LiteralPath '${registry}' -ErrorAction SilentlyContinue`,
    );
  else
    powershell(
      `Set-Item -LiteralPath '${registry}' -Value $env:PRETTYLISA_PREVIOUS_HOST`,
      { ...process.env, PRETTYLISA_PREVIOUS_HOST: previous },
    );
}
