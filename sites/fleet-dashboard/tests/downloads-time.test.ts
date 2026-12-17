import test from "node:test";
import assert from "node:assert/strict";
import { clock, date, TIME_ZONE_LABEL } from "../src/time.ts";
import { tvPackages, chromeInstallerUrl, readClients, downloadUrls, sourceUrls, simulatorUrl, installNotes, channelBackends, channelUrl, loadCatalogs } from "../src/downloads.ts";

test("Android TV needs a complete verified testing set with fixed local APK paths", () => {
  const sha256 = "a".repeat(64);
  const variants = Object.fromEntries(tvPackages.map(({ abi, url }, i) => [abi, { url, sha256, bytes: 100 + i }]));
  const tv = { ...variants["arm64-v8a"], abi: "arm64-v8a", variants, version: "0.1.0", package_kind: "android-tv",
    published_at: "2026-12-16T00:00:00Z", backend: channelBackends.testing, sources_sha256: sha256, sources_url: sourceUrls["android-tv"] };
  const catalog = { schema: 1, clients: { "android-tv": tv } };
  assert.deepEqual(readClients(catalog, "testing")["android-tv"]?.tvSizes, [100, 101, 102, 103]);
  assert.equal(channelUrl("testing", tvPackages[1].url), "/dashboard/downloads/testing/android-tv-arm32.apk");
  assert.deepEqual(readClients(catalog, "production"), {});
  const release = { ...tv, backend: channelBackends.production, application_id: "com.prettylisavpn.tv",
    build_type: "release", certificate_sha256: "7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679" };
  const prod = { schema: 1, clients: { "android-tv": release } };
  assert.deepEqual(readClients(prod, "production")["android-tv"]?.tvSizes, [100, 101, 102, 103]);
  assert.deepEqual(readClients(prod, "testing"), {});
  assert.equal(channelUrl("production", tvPackages[3].url), "/dashboard/downloads/production/android-tv-x86.apk");
  for (const bad of [{ build_type: "debug" }, { certificate_sha256: sha256 }, { application_id: "com.prettylisavpn.tv.dev" }]) {
    assert.deepEqual(readClients({ schema: 1, clients: { "android-tv": { ...release, ...bad } } }, "production"), {});
  }
  variants["armeabi-v7a"].url = "https://untrusted.invalid/tv.apk";
  assert.deepEqual(readClients(catalog, "testing"), {});
});

test("production and test downloads keep independent versions and fixed channel paths", async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async input => {
    const url = String(input); calls.push(url);
    const testing = url.includes("/testing/");
    return new Response(JSON.stringify({ schema: 1, clients: { android: {
      version: testing ? "0.30.9" : "0.30.3", published_at: "2026-11-24T10:00:00Z", bytes: 100,
      backend: channelBackends[testing ? "testing" : "production"],
    } } }));
  };
  const catalogs = await loadCatalogs(fetcher);
  assert.equal(catalogs.production.clients.android?.version, "0.30.3");
  assert.equal(catalogs.testing.clients.android?.version, "0.30.9");
  assert.deepEqual(calls, ["/dashboard/downloads/production/index.json", "/dashboard/downloads/testing/index.json"]);
  assert.equal(channelUrl("testing", sourceUrls.android!), "/dashboard/downloads/testing/android-sources.tar.gz");
  assert.equal(channelUrl("production", simulatorUrl), "/dashboard/downloads/production/ios-simulator.zip");
  assert.throws(() => channelUrl("testing", "https://untrusted.invalid/app.apk"));
});

test("a failed channel never replaces its files with the other channel", async () => {
  const client = { version: "0.30.3", published_at: "2026-11-24T10:00:00Z", bytes: 100 };
  const fetcher: typeof fetch = async input => {
    if (String(input).includes("/testing/")) throw new Error("offline");
    return new Response(JSON.stringify({ schema: 1, clients: { android: client } }));
  };
  const catalogs = await loadCatalogs(fetcher);
  assert.equal(catalogs.production.clients.android?.version, "0.30.3");
  assert.equal(catalogs.testing.unavailable, true);
  assert.deepEqual(catalogs.testing.clients, {});
  for (const channel of ["production", "testing"] as const) {
    const other = channel === "production" ? "testing" : "production";
    assert.deepEqual(readClients({ schema: 1, clients: { android: { ...client, backend: channelBackends[other] } } }, channel), {});
  }
  assert.deepEqual(readClients({ schema: 1, clients: { android: client } }, "testing"), {});
});

test("GMT+3 remains fixed, including midnight rollover and summer/winter", () => {
  assert.equal(TIME_ZONE_LABEL, "GMT+3");
  assert.equal(clock("2026-10-28T21:05:00Z"), "00:05");
  assert.match(date("2026-10-28T21:05:00Z", false), /^29 /);
  assert.equal(clock("2026-01-01T10:30:00Z"), "13:30");
  assert.equal(clock("2026-07-01T10:30:00Z"), "13:30");
  assert.equal(date(null), "—");
});

test("Simulator link requires its own verified companion; legacy iOS keeps device only", () => {
  const client = { version: "0.1.0", published_at: "2026-11-05T12:00:00Z", bytes: 20000, package_kind: "unsigned-app" };
  const companion = { simulator_url: simulatorUrl, simulator_sha256: "a".repeat(64), simulator_bytes: 19000 };
  const parse = (fields: object) => readClients({ schema: 1, clients: { ios: { ...client, ...fields } } }).ios;
  assert.equal(parse({})?.has_simulator, undefined);
  assert.equal(parse(companion)?.has_simulator, true);
  for (const fields of [{ simulator_url: downloadUrls.ios }, { simulator_url: "https://untrusted.invalid" }, { simulator_sha256: "bad" }, { simulator_bytes: 0 }]) {
    assert.equal(parse({ ...companion, ...fields })?.has_simulator, undefined);
  }
  assert.equal(simulatorUrl, "/dashboard/downloads/ios-simulator.zip");
  assert.match(installNotes.ios, /Appetize/);
});

test("downloads tolerate a missing platform and never use catalog-controlled links", () => {
  const client = { version: "0.14.0", published_at: "2026-10-28T12:00:00Z", bytes: 25000000 };
  assert.deepEqual(readClients({ schema: 1, clients: { android: { ...client, url: "https://untrusted.invalid" } } }), { android: client });
  assert.equal(downloadUrls.android, "/dashboard/downloads/android.apk");
  assert.equal(downloadUrls.windows, "/dashboard/downloads/windows.exe");
  assert.deepEqual(readClients({ schema: 1, clients: { android: { ...client, published_at: "invalid" }, windows: { ...client, bytes: -1 } } }), {});
  assert.throws(() => readClients({ clients: {} }));
  assert.equal(readClients({ schema: 1, clients: { android: { ...client, sources_url: sourceUrls.android, sources_sha256: "a".repeat(64) } } }).android?.has_sources, true);
  assert.equal(readClients({ schema: 1, clients: { android: { ...client, sources_url: "https://untrusted.invalid/source", sources_sha256: "a".repeat(64) } } }).android?.has_sources, undefined);
});

test("download CPU label accepts only the verified phone architecture", () => {
  const client = { version: "0.15.1", published_at: "2026-10-29T12:00:00Z", bytes: 30000000 };
  const parse = (abi: unknown) => readClients({ schema: 1, clients: { android: { ...client, abi } } }).android;
  assert.equal(parse("arm64-v8a")?.abi, "arm64-v8a");
  assert.equal(parse("untrusted")?.abi, undefined);
  assert.equal(parse(undefined)?.abi, undefined);
});

test("Chrome and unsigned Apple packages use fixed links and explicit installation instructions", () => {
  const client = { version: "0.1.0", published_at: "2026-11-05T12:00:00Z", bytes: 20000 };
  const clients = readClients({ schema: 1, clients: {
    chrome: { ...client, package_kind: "unpacked-extension", url: "https://untrusted.invalid" },
    ios: { ...client, package_kind: "unsigned-app", sources_url: sourceUrls.ios, sources_sha256: "a".repeat(64) },
    macos: { ...client, package_kind: "unsigned-app" },
  } });
  assert.deepEqual(Object.keys(clients), ["chrome", "ios", "macos"]);
  assert.equal(clients.ios?.has_sources, true);
  assert.equal(downloadUrls.chrome, "/dashboard/downloads/chrome-extension.zip");
  assert.equal(downloadUrls.ios, "/dashboard/downloads/ios-unsigned.zip");
  assert.equal(downloadUrls.macos, "/dashboard/downloads/macos-unsigned.zip");
  assert.match(installNotes.chrome, /chrome:\/\/extensions/);
  assert.match(installNotes.ios, /подпись и профиль Apple/);
  assert.match(installNotes.macos, /Network Extension/);
  assert.deepEqual(readClients({ schema: 1, clients: { ios: client, chrome: { ...client, package_kind: "store" }, macos: { ...client, package_kind: "simulator" } } }), {});
});

test("Chrome EXE is offered only for a verified fixed-path companion; legacy ZIP stays valid", () => {
  const chrome = {version:"1.1.0",published_at:"2026-12-06T12:00:00Z",bytes:12,package_kind:"unpacked-extension",installer_url:chromeInstallerUrl,installer_sha256:"a".repeat(64),installer_bytes:42};
  const parse = (value: unknown) => readClients({schema:1, clients:{chrome:value}}).chrome;
  assert.equal(parse(chrome)?.installer_bytes,42);
  assert.equal(parse({...chrome,installer_url:"https://untrusted.invalid"})?.installer_bytes,undefined);
  assert.equal(parse({...chrome,installer_sha256:"bad"})?.installer_bytes,undefined);
  assert.equal(parse({...chrome,installer_bytes:NaN})?.installer_bytes,undefined);
  assert.equal(parse({...chrome,installer_url:undefined})?.version,"1.1.0");
  assert.equal(channelUrl("testing",chromeInstallerUrl),"/dashboard/downloads/testing/chrome-setup.exe");
});
