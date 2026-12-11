import process from "node:process";
import { chromium } from "@playwright/test";
import { transformWithEsbuild } from "vite";
import { createServer } from "node:http";
import { Buffer } from "node:buffer";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

// Real Chromium PAC failover on loopback sockets; no account or live VPN.
// Compile the current policy generator and its method validation dependency.
const methodCode = await transformWithEsbuild(
  await readFile("src/methods.ts", "utf8"),
  "methods.ts",
  { target: "es2022" },
);
const methodURL =
  "data:text/javascript;base64," +
  Buffer.from(methodCode.code).toString("base64");
const routingCode = await transformWithEsbuild(
  await readFile("../../packages/client-routing/apiFailover.ts", "utf8"),
  "apiFailover.ts",
  { target: "es2022" },
);
const routingURL =
  "data:text/javascript;base64," +
  Buffer.from(routingCode.code).toString("base64");
const { code } = await transformWithEsbuild(
  (await readFile("src/model.ts", "utf8"))
    .replace(
      'import { apiOrigins } from "../../../packages/client-routing/apiFailover";',
      `import { apiOrigins } from "${routingURL}";`,
    )
    .replace(
      'import { isMethod, type Method } from "./methods";',
      `import { isMethod } from "${methodURL}";`,
    )
    .replace(
      'import { target } from "./deployment";',
      'const target = {api:"https://api.prettylisavpn.com",website:"https://prettylisavpn.com"};',
    ),
  "model.ts",
  { target: "es2022" },
);
const { proxySettings } = await import(
  "data:text/javascript;base64," + Buffer.from(code).toString("base64")
);
const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
};
let directCalls = 0,
  proxyCalls = 0;
const direct = createServer((_req, res) => {
  directCalls++;
  res.end("direct");
});
const proxy = createServer((_req, res) => {
  proxyCalls++;
  res.end("proxy");
});
const directPort = await listen(direct),
  proxyPort = await listen(proxy);
const unavailable = createServer();
const unavailablePort = await listen(unavailable);
await new Promise((resolve) => unavailable.close(resolve));
const profile = await mkdtemp(path.join(tmpdir(), "pl-routing-review-"));
const extension = path.resolve("dist");
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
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
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--host-resolver-rules=MAP route.example 127.0.0.1, MAP prettylisavpn.com 127.0.0.1",
    ],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      if ((await chrome.storage.session.get("private")).private) return;
      await new Promise((r) => globalThis.setTimeout(r, 20));
    }
    throw new Error("worker not ready");
  });
  const page = await context.newPage();
  async function set(mode, automatic_route, port, domains = []) {
    const value = proxySettings(
      { scheme: "https", host: "127.0.0.1", port },
      { mode, domains, automatic_route },
    );
    // The fixture proxy is plaintext loopback only. Production still emits HTTPS.
    value.pacScript.data = value.pacScript.data.replaceAll(
      "HTTPS 127.0.0.1:",
      "PROXY 127.0.0.1:",
    );
    await worker.evaluate(
      (value) => chrome.proxy.settings.set({ value, scope: "regular_only" }),
      value,
    );
  }
  // Regression: excluded sites remain direct, every other browser request
  // uses the proxy, including after replacing a saved include policy.
  await set("include", false, proxyPort, ["route.example"]);
  await page.goto(`http://route.example:${directPort}/include`);
  assert.equal(await page.textContent("body"), "proxy");
  await set("exclude", false, proxyPort, ["route.example"]);
  await page.goto(`http://route.example:${directPort}/excluded`);
  assert.equal(await page.textContent("body"), "direct");
  await set("exclude", false, proxyPort, ["other.example"]);
  await page.goto(`http://route.example:${directPort}/protected`);
  assert.equal(await page.textContent("body"), "proxy");
  await set("all", true, unavailablePort);
  await page.goto(`http://route.example:${directPort}/`, { timeout: 10000 });
  assert.equal(await page.textContent("body"), "direct");
  await set("include", true, proxyPort);
  await page.goto(`http://route.example:${unavailablePort}/`, {
    timeout: 10000,
  });
  assert.equal(await page.textContent("body"), "proxy");
  assert.ok(directCalls > 0 && proxyCalls > 0);
  const before = proxyCalls;
  await set("include", false, proxyPort);
  await assert.rejects(
    page.goto(`http://route.example:${unavailablePort}/off`, {
      timeout: 10000,
    }),
  );
  assert.equal(proxyCalls, before);
  const directBefore = directCalls;
  await set("all", true, unavailablePort);
  await assert.rejects(
    page.goto(`http://prettylisavpn.com:${directPort}/probe`, {
      timeout: 10000,
    }),
  );
  assert.equal(directCalls, directBefore, "probe used direct fallback");
  console.log(
    "Chromium PAC: VPN/direct connection fallback, opt-out and strict probe passed",
  );
} finally {
  await context?.close();
  direct.closeAllConnections();
  proxy.closeAllConnections();
  await Promise.all([
    new Promise((r) => direct.close(r)),
    new Promise((r) => proxy.close(r)),
  ]);
  assert.equal(path.dirname(path.resolve(profile)), path.resolve(tmpdir()));
  assert.ok(path.basename(profile).startsWith("pl-routing-review-"));
  await rm(profile, { recursive: true, force: true });
}
