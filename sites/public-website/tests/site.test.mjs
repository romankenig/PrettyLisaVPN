import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { pages, locales, escape } from "../src/pages.mjs";
import {
  languages,
  platforms,
  legalKeys,
  routeFor,
} from "../src/structure.mjs";
import { website, releaseBlockers } from "../src/model.mjs";
import { releaseMetadata } from "../src/downloads.mjs";
import { build, dist, root } from "../scripts/build.mjs";
import { createPreviewServer, headers } from "../scripts/preview.mjs";
import { portalCopy } from "../src/portal-copy.mjs";
import {
  indexableRoutes,
  publicRobots,
  previewRobots,
  sitemap,
} from "../src/seo.mjs";

test("search includes only public localized pages with self-canonical URLs", () => {
  const all = pages();
  const expected = languages.flatMap((language) =>
    [
      "/",
      "/download/android/",
      "/download/android-tv/",
      "/download/windows/",
      "/legal/terms/",
      "/legal/privacy/",
      "/legal/refunds/",
      "/legal/payments/",
    ].map((route) => routeFor(language, route)),
  );
  assert.deepEqual([...indexableRoutes].sort(), expected.sort());
  for (const [route, html] of all) {
    if (expected.includes(route)) {
      assert.doesNotMatch(html, /noindex|nofollow/);
      assert.equal((html.match(/rel="canonical"/g) ?? []).length, 1);
      assert.ok(
        html.includes(
          `rel="canonical" href="https://prettylisavpn.com${route}"`,
        ),
      );
    } else {
      assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
      assert.doesNotMatch(html, /rel="canonical"/);
    }
  }
  const locations = [...sitemap().matchAll(/<loc>(.*?)<\/loc>/g)].map(
    (match) => match[1],
  );
  assert.equal(new Set(locations).size, 48);
  assert.deepEqual(
    locations.sort(),
    expected.map((route) => `https://prettylisavpn.com${route}`).sort(),
  );
  assert.doesNotMatch(
    sitemap(),
    /account|404|chrome|build-identity|lastmod|yandex_/,
  );
  assert.doesNotMatch(publicRobots, /^Disallow: \/$/m);
  assert.match(
    publicRobots,
    /Sitemap: https:\/\/prettylisavpn.com\/sitemap.xml/,
  );
});

test("shared FAQ preserves paragraphs, PREMIUM and ordered support links in every locale", () => {
  for (const language of languages) {
    const questions = locales[language].help.questions;
    assert.equal(questions.length, 9);
    const premium = questions.find((item) => item.id === "premium");
    assert.match(premium.q, /⭐ PREMIUM/);
    assert.equal(premium.a.split("\n\n").length, 6);
    const troubleshooting = questions.find(
      (item) => item.id === "troubleshoot",
    );
    assert.deepEqual(
      troubleshooting.a.split("\n\n").map((p) => p.slice(0, 2)),
      ["1.", "2.", "3.", "4."],
    );
    for (const id of ["protect", "code", "payments", "split"])
      assert.ok(questions.find((item) => item.id === id).a.includes("\n\n"));
    assert.deepEqual(questions.find((item) => item.id === "payments").links, [
      "payments",
      "support",
    ]);
    assert.deepEqual(questions.find((item) => item.id === "connect").links, []);
  }
});

test("public plan benefits match Android in every language and in the purchase portal", async () => {
  for (const language of languages) {
    const android = await readFile(
      path.resolve(
        root,
        `../../apps/android/app/src/main/res/values${language === "en" ? "" : "-" + language}/strings.xml`,
      ),
      "utf8",
    );
    const value = (key) =>
      android.match(new RegExp(`<string name="${key}">([^<]+)</string>`))[1];
    const p = locales[language].pricing;
    const portal = portalCopy[language === "zh" ? "zh-CN" : language];
    assert.equal(p.description, value("plan_unlimited"));
    assert.deepEqual(
      p.features,
      ["plan_all_countries", "plan_five_devices", "plan_split"].map(value),
    );
    assert.equal(p.free, value("plan_hour"));
    assert.deepEqual(
      p.freeFeatures,
      ["plan_free_countries", "plan_split"].map(value),
    );
    assert.equal(p.demo.description, value("plan_quarter_hour"));
    assert.deepEqual(
      p.demo.features,
      ["plan_auto_only", "plan_device_only", "plan_all_traffic_only"].map(
        value,
      ),
    );
    assert.deepEqual(
      [portal.unlimited, portal.premiumServers, portal.devices, portal.traffic],
      [p.description, ...p.features],
    );
    const html = pages().get(routeFor(language));
    for (const label of ["premium ⭐", "free 🕊️", "demo ⏳"])
      assert.ok(html.includes(label));
  }
});

test("homepage pairs real device screens and emphasizes one account without editorial captions", () => {
  for (const language of languages) {
    const html = pages().get(routeFor(language));
    assert.equal((html.match(/class="device-pair"/g) ?? []).length, 2);
    assert.equal((html.match(/class="device-laptop"/g) ?? []).length, 2);
    assert.equal((html.match(/class="device-phone"/g) ?? []).length, 2);
    assert.ok(
      html.includes(
        `<strong class="account-highlight">${escape(locales[language].platforms.account)}</strong>`,
      ),
    );
    assert.doesNotMatch(html, /figcaption|eyebrow|data-price-reference-note/);
  }
});

function shape(value) {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, shape(child)]),
    );
  assert.equal(typeof value, "string");
  assert.ok(value.trim());
  return "string";
}

test("header sign-in uses the localized account portal on every page", () => {
  for (const [route, html] of pages()) {
    const language =
      languages.find((code) => route.startsWith(`/${code}/`)) ?? "ru";
    const header = html.match(/<header[\s\S]*?<\/header>/)[0];
    const label = portalCopy[language === "zh" ? "zh-CN" : language].signIn;
    assert.ok(
      header.includes(
        `class="button header-login" href="${routeFor(language, "/account/")}">${escape(label)}</a>`,
      ),
    );
  }
});

test("homepage punctuation and platform brand casing match the requested copy", () => {
  const all = pages();
  assert.ok(all.get("/").includes("ваш интернет,<br>ваши правила."));
  const names = {
    android: "Android",
    windows: "Windows",
    chrome: "Chrome",
    "android-tv": "Android TV",
    ios: "iOS",
    macos: "macOS",
    linux: "Linux",
  };
  for (const language of languages) {
    assert.match(locales[language].hero.title, /[,，]\n/);
    assert.deepEqual(locales[language].platforms.names, names);
    for (const [id, name] of Object.entries(names)) {
      assert.ok(all.get(routeFor(language)).includes(`<strong>${name}</strong>`));
      assert.ok(
        all.get(routeFor(language, `/download/${id}/`)).includes(` ${name}</h1>`),
      );
    }
  }
});

test("billing preserves the published moderation layout and uses API-owned pricing", () => {
  for (const language of languages) {
    const all = pages();
    const html = all.get(routeFor(language));
    assert.doesNotMatch(html, /platega test/i);
    assert.equal((html.match(/class="document-button"/g) ?? []).length, 4);
    assert.match(html, /id="documents"/);
    assert.doesNotMatch(html, /183475316809|Кениг Роман|Roman Kenig/);
    assert.match(html, /android-home\.png/);
    assert.match(html, /data-price="RUB"/);
    assert.match(html, /data-price="USD"/);
    assert.doesNotMatch(html, /name="currency"/);
    assert.match(html, /data-free-currency="RUB"/);
    assert.match(html, /data-free-currency="USD"/);
    const pricing = html.match(/<section class="pricing[\s\S]*?<\/section>/)[0];
    const purchaseLabel = `>${escape(locales[language].pricing.buy)}</a>`;
    assert.equal(pricing.split(purchaseLabel).length - 1, 2);
    for (const currency of ["RUB", "USD"])
      assert.ok(
        pricing.includes(
          `data-buy="${routeFor(language, "/account/")}?currency=${currency}"`,
        ),
      );
    assert.ok(
      !pricing.includes(`>${escape(locales[language].pricing.manage)}</a>`),
    );
    assert.doesNotMatch(
      html,
      /data-amount-minor=|data-purchase=|id="payment-dialog"/,
    );
    assert.match(html, new RegExp(`href="${routeFor(language, "/account/")}"`));
    assert.match(all.get(routeFor(language, "/account/")), /data-portal/);
  }
});
test("Free links to the localized account and DEMO jumps to the platform picker", () => {
  const all = pages();
  for (const language of languages) {
    const html = all.get(routeFor(language));
    const premium = html.indexOf('class="plan premium-plan"');
    const free = html.indexOf('class="plan free-plan"');
    const demo = html.indexOf('class="demo-plan"');
    assert.ok(premium >= 0 && free > premium && demo > free);
    const section = html.slice(demo, html.indexOf("</aside>", demo));
    assert.ok(
      section.includes(escape(locales[language].pricing.demo.description)),
    );
    const pricing = locales[language].pricing;
    assert.ok(
      html.slice(free, demo).includes(
        `<a class="button plan-action" href="${routeFor(language, "/account/")}">${escape(pricing.upgrade)}</a>`,
      ),
    );
    assert.ok(
      section.includes(
        `<a class="button plan-action" href="#download">${escape(pricing.demo.button)}</a>`,
      ),
    );
    assert.doesNotMatch(pricing.demo.button, /android/i);
    assert.ok(html.includes('<section class="platforms-section" id="download">'));
    if (language === "ru") assert.equal(pricing.demo.button, "попробовать");
  }
});
test("all six client languages have complete UI, download instructions and four documents", async () => {
  assert.deepEqual(languages, ["ru", "en", "de", "fr", "es", "zh"]);
  const windows = await readFile(
    path.resolve(root, "../../apps/windows/src/i18n/language.ts"),
    "utf8",
  );
  const android = await readFile(
    path.resolve(
      root,
      "../../apps/android/app/src/main/java/com/prettylisavpn/android/ui/AppPresentation.kt",
    ),
    "utf8",
  );
  for (const code of languages) {
    assert.deepEqual(shape(locales[code]), shape(locales.ru), code);
    assert.ok(windows.includes(`"${code}"`), code);
    assert.ok(android.includes(`"${code}"`), code);
    assert.equal(
      (JSON.stringify(locales[code]).match(/prettylisavpn(?!\.com)/g) ?? [])
        .length,
      0,
    );
  }
  assert.throws(() => routeFor("unknown"));
  assert.equal(escape('<script>"&'), "&lt;script&gt;&quot;&amp;");
});
test("home has five sections including database-backed prices, no launch notice and seven distinct platform pages", () => {
  const all = pages();
  assert.equal(all.size, 102);
  for (const language of languages) {
    const html = all.get(routeFor(language));
    assert.equal((html.match(/<section /g) ?? []).length, 5);
    assert.equal((html.match(/class="launch"/g) ?? []).length, 0);
    assert.equal((html.match(/class="platform-card /g) ?? []).length, 7);
    assert.match(html, /<h2 class="faq-title">FAQ<\/h2>/);
    const questions = html
      .split('<div class="questions">')[1]
      .split("<aside")[0];
    assert.equal((questions.match(/<details>/g) ?? []).length, 9);
    assert.doesNotMatch(questions, /\[[^\]]+\]/);

    assert.match(questions, /<a href="mailto:help@prettylisavpn.com">/);
    const protectionAnswer = questions
      .split('<div class="faq-answer">')[4]
      .split("</details>")[0];
    assert.match(protectionAnswer, /https/i);
    assert.doesNotMatch(protectionAnswer, /<a /);
    for (const platform of platforms) {
      const page = all.get(routeFor(language, `/download/${platform.id}/`));
      assert.ok(page);
      assert.doesNotMatch(
        page,
        /class="download-card stores"|class="store-option"/,
      );
      if (platform.file) {
        assert.ok(page.includes(`href="/downloads/${platform.file}" download`));
        if (platform.id === "chrome") {
          assert.ok(page.includes("chrome://extensions"));
          assert.ok(page.includes("manifest.json"));
          assert.ok(!page.includes("windows-home.png"));
          assert.ok(!page.includes("chrome-sources.tar.gz"));
        } else
          assert.ok(page.includes(`/downloads/${platform.id}-sources.tar.gz`));
      } else if (platform.storeUrl) {
        assert.ok(page.includes(`href="${platform.storeUrl}?hl=${language}"`));
        assert.doesNotMatch(page, /href="\/downloads\/|class="button" disabled|chrome:\/\/extensions/);
        assert.match(page, /chrome-store-card/);
      } else {
        assert.ok(page.includes(escape(locales[language].platforms.soon)));
        assert.doesNotMatch(page, /href="\/downloads\//);
        assert.match(page, /class="button" disabled/);
      }
    }
  }
});
test("TV uses fixed APK links and per-ABI integrity data in every language", () => {
  const tv = { version: "1.0.0", variants: {} };
  const index = { schema: 1, clients: { "android-tv": tv } };
  const all = pages();
  for (const [abi, file] of Object.entries({
    "arm64-v8a": "android-tv.apk", "armeabi-v7a": "android-tv-arm32.apk",
    x86: "android-tv-x86.apk", x86_64: "android-tv-x64.apk",
  })) {
    assert.equal(releaseMetadata(index, "android-tv", "en", abi), null);
    const sha256 = String(Object.keys(tv.variants).length).repeat(64);
    tv.variants[abi] = { bytes: 45000000, sha256, url: "https://invalid.example/" };
    for (const lang of languages) {
      const html = all.get(routeFor(lang, "/download/android-tv/"));
      assert.ok(html.includes(`href="/downloads/${file}" download`));
      assert.ok(html.includes(`data-abi="${abi}"`));
      assert.doesNotMatch(html, /windows-home|android-home|button" disabled/);
      const meta = releaseMetadata(index, "android-tv", lang, abi);
      assert.equal(meta.sha256, sha256);
      assert.equal(meta.version, tv.version);
      assert.equal(meta.url, undefined);
    }
  }
  assert.equal(releaseMetadata(index, "android-tv", "en", "unknown"), null);
});

test("Windows direct installer and matching sources are available in all locales", () => {
  for (const language of languages) {
    const html = pages().get(routeFor(language, "/download/windows/"));
    assert.match(html, /href="\/downloads\/windows.exe" download/);
    assert.match(html, /href="\/downloads\/windows-sources.tar.gz" download/);
    assert.match(html, /href="\/downloads\/windows-licenses.txt"/);
    assert.match(html, /data-release="windows"/);
    assert.doesNotMatch(html, /class="button" disabled|class="store-option"/);
  }
});
test("all links and anchors resolve; documents and language links preserve context", () => {
  const all = pages();
  const files = new Set([
    "android.apk",
    "android-tv.apk",
    "android-tv-arm32.apk",
    "android-tv-x86.apk",
    "android-tv-x64.apk",
    "android-tv-sources.tar.gz",
    "windows.exe",
    "chrome-extension.zip",
    "android-sources.tar.gz",
    "windows-sources.tar.gz",
    "windows-licenses.txt",
  ]);
  for (const [route, html] of all) {
    assert.equal(
      html.match(/<title>(.*?)<\/title>/)?.[1],
      "PrettyLisaVPN",
      route,
    );
    assert.match(
      html,
      /rel="icon" href="\/assets\/favicon-light.svg" type="image\/svg\+xml"/,
    );
    assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1, route);
    assert.equal((html.match(/hreflang=/g) ?? []).length, 12);
    assert.doesNotMatch(
      html,
      /Stripe|Cryptomus|1Plat|черновик|не утверждён|предпросмотр|<iframe|type="password"|autocomplete="cc-/i,
    );
    for (const [, href] of html.matchAll(/href="([^" ]+)"/g)) {
      if (href.startsWith("mailto:") || href.startsWith("https:")) continue;
      const url = new URL(href, "https://prettylisavpn.com" + route);
      if (url.pathname.startsWith("/assets/")) continue;
      if (url.pathname.startsWith("/downloads/")) {
        assert.ok(files.has(url.pathname.split("/").at(-1)));
        continue;
      }
      assert.ok(all.has(url.pathname), `${route} → ${href}`);
      if (url.hash)
        assert.ok(
          all.get(url.pathname).includes(`id="${url.hash.slice(1)}"`),
          `${route} → ${href}`,
        );
    }
    assert.equal((html.match(/class="legal-links"/g) ?? []).length, 1);
  }
  for (const route of [
    "/plans/",
    "/checkout/",
    "/readiness/",
    "/legal/seller/",
    "/legal/acceptable-use/",
  ])
    assert.ok(!all.has(route));
  assert.equal(legalKeys.length, 4);
});
test("legal templates keep numbered sections, working contents and every localized clause", () => {
  const all = pages();
  for (const language of languages) {
    for (const key of legalKeys) {
      assert.doesNotMatch(
        JSON.stringify(locales[language].legal[key]),
        /PREMIUM|PLATINUM|DEMO|\bSBP\b|СБП|Platega/i,
      );
      assert.doesNotMatch(
        JSON.stringify(locales[language].legal[key]),
        /\bFREE\b/,
      );
    }
    for (const [key, sectionCount] of [
      ["terms", 10],
      ["privacy", 7],
    ]) {
      const document = locales[language].legal[key];
      const html = all.get(routeFor(language, `/legal/${key}/`));
      assert.equal(document.length, sectionCount);
      assert.equal(
        (html.match(/class="document-section"/g) ?? []).length,
        sectionCount,
      );
      assert.match(html, /class="document-contents"/);
      assert.match(html, /class="document-list"/);
      assert.match(html, /href="mailto:help@prettylisavpn.com"/);
      assert.doesNotMatch(
        html,
        /183475316809|Кениг Роман|Roman Kenig|ваш сайт|тг бот|\/start/,
      );
      for (const [index, section] of document.entries()) {
        assert.ok(html.includes(`href="#section-${index + 1}"`));
        assert.ok(html.includes(`id="section-${index + 1}"`));
        for (const [
          paragraphIndex,
          paragraph,
        ] of section.paragraphs.entries()) {
          // The template's final acceptance sentence is intentionally unnumbered.
          if (key === "terms" && index === 9 && paragraphIndex === 1) continue;
          assert.ok(
            paragraph.startsWith(`${index + 1}.${paragraphIndex + 1}. `),
          );
        }
      }
    }
  }
});

test("legal section titles, paragraphs and list items are escaped before rendering", () => {
  const section = locales.ru.legal.terms[0];
  const previous = { title: section.title, paragraphs: section.paragraphs };
  try {
    section.title = '<img src=x onerror="alert(1)">';
    section.paragraphs = [
      '1.1. <script>alert(1)</script>\n<a href="javascript:alert(1)">unsafe</a>\nhelp@prettylisavpn.com',
    ];
    const html = pages().get("/legal/terms/");
    assert.ok(html.includes(escape(section.title)));
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /<li>&lt;a href=&quot;javascript:/);
    assert.match(html, /<li><a href="mailto:help@prettylisavpn.com">/);
    assert.doesNotMatch(html, /<img src=x|<script>alert|href="javascript:/);
  } finally {
    Object.assign(section, previous);
  }
});

test("release metadata is optional, validated and cannot change download destinations", () => {
  const data = {
    version: "0.21.0",
    bytes: 28990237,
    sha256: "a".repeat(64),
    url: "https://attacker.invalid/",
  };
  const index = {
    schema: 1,
    clients: { android: data, windows: data, chrome: data },
  };
  for (const platform of ["android", "windows", "chrome"]) {
    for (const language of languages) {
      const result = releaseMetadata(index, platform, language);
      assert.equal(result.version, "0.21.0");
      assert.equal(result.sha256, data.sha256);
      assert.ok(result.size.length);
      assert.equal(result.url, undefined);
    }
  }
  for (const value of [null, {}, { schema: 2, clients: index.clients }])
    assert.equal(releaseMetadata(value, "android"), null);
  for (const patch of [
    { version: "<img>" },
    { bytes: -1 },
    { bytes: 1.5 },
    { sha256: "<script>" },
  ])
    assert.equal(
      releaseMetadata(
        { schema: 1, clients: { android: { ...data, ...patch } } },
        "android",
      ),
      null,
    );
  assert.equal(releaseMetadata(index, "ios"), null);
});
test("screenshots retain exact native artifact bytes and recorded provenance", async () => {
  const provenance = JSON.parse(
    await readFile(path.join(root, "assets/screenshots/sources.json"), "utf8"),
  );
  const raw = JSON.stringify(provenance);
  for (const file of ["windows-home", "android-home"]) {
    const bytes = await readFile(
      path.join(root, `assets/screenshots/${file}.png`),
    );
    assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    assert.ok(raw.includes(createHash("sha256").update(bytes).digest("hex")));
    assert.ok(raw.includes(file + ".png"));
  }
});
test("commercial launch remains separate from authorized informational publication", () => {
  assert.equal(website.renewal, "MONTHLY_SUBSCRIPTION");
  assert.equal(website.paymentAdapterImplemented, false);
  assert.equal(website.providers.platega.approved, false);
  assert.ok(
    releaseBlockers().includes("Нет одобренного и настроенного способа оплаты"),
  );
  const result = spawnSync(process.execPath, ["scripts/build.mjs"], {
    cwd: root,
    env: { ...process.env, SITE_RELEASE: "1" },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Publication blocked/);
});
test("clean build removes stale routes and HTTP serves localized assets without accepting payments", async (t) => {
  await mkdir(path.join(dist, "readiness"), { recursive: true });
  await writeFile(path.join(dist, "readiness/index.html"), "obsolete");
  await build();
  await assert.rejects(stat(path.join(dist, "readiness/index.html")));
  assert.equal(
    await readFile(path.join(dist, "robots.txt"), "utf8"),
    publicRobots,
  );
  assert.equal(
    await readFile(path.join(dist, "sitemap.xml"), "utf8"),
    sitemap(),
  );
  assert.ok(
    (await readFile(path.join(dist, "_headers"), "utf8")).includes(
      `Content-Security-Policy: ${headers["Content-Security-Policy"]}`,
    ),
  );
  assert.equal(
    await readFile(path.join(dist, "assets/google-tag.js"), "utf8"),
    await readFile(path.join(root, "src/google-tag.js"), "utf8"),
  );
  assert.equal(
    await readFile(path.join(dist, "assets/yandex-metrika.js"), "utf8"),
    await readFile(path.join(root, "src/yandex-metrika.js"), "utf8"),
  );
  const server = createPreviewServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal(
    await (await fetch(origin + "/robots.txt")).text(),
    previewRobots,
  );
  const noscript = await fetch(origin + "/assets/yandex-noscript.gif");
  assert.equal(noscript.status, 204);
  assert.equal(noscript.headers.get("location"), null);
  const previewSitemap = await fetch(origin + "/sitemap.xml");
  assert.equal(previewSitemap.status, 200);
  assert.match(previewSitemap.headers.get("content-type"), /^application\/xml/);
  assert.equal(previewSitemap.headers.get("x-robots-tag"), "noindex, nofollow");
  const verification = await fetch(
    origin + "/shop-verification-xO2ZZeK02A.txt",
  );
  assert.equal(verification.status, 200);
  assert.match(verification.headers.get("content-type"), /^text\/plain/);
  assert.equal(
    (await verification.text()).trim(),
    "shop-verification-xO2ZZeK02A",
  );
  const yandexVerification = await fetch(
    origin + "/yandex_457093ed2da9a3f7.html",
  );
  assert.equal(yandexVerification.status, 200);
  assert.match(yandexVerification.headers.get("content-type"), /^text\/html/);
  const yandexHtml = await yandexVerification.text();
  assert.equal(
    yandexHtml,
    await readFile(
      path.join(root, "public/yandex_457093ed2da9a3f7.html"),
      "utf8",
    ),
  );
  assert.match(yandexHtml, /<body>Verification: 457093ed2da9a3f7<\/body>/);
  const identity = await (await fetch(origin + "/build-identity.json")).json();
  assert.equal(
    identity.version,
    JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).version,
  );
  assert.equal(identity.source_sha, process.env.WEBSITE_SOURCE_SHA ?? null);
  for (const route of pages().keys()) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    assert.match(
      response.headers.get("content-security-policy"),
      /form-action 'none'/,
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  }
  for (const asset of [
    "lock.svg",
    "favicon-light.svg",
    "favicon-dark.svg",
    "Rubik.ttf",
    "OFL.txt",
    "app.js",
    "google-tag.js",
    "yandex-metrika.js",
    "downloads.mjs",
    "style.css",
    "screenshots/windows-home.png",
    "screenshots/android-home.png",
  ])
    assert.equal((await fetch(origin + "/assets/" + asset)).status, 200);
  const lock = await readFile(path.join(dist, "assets/lock.svg"), "utf8");
  for (const [theme, color] of [
    ["light", "#2c016d"],
    ["dark", "#e4e4e4"],
  ]) {
    const response = await fetch(origin + `/assets/favicon-${theme}.svg`);
    assert.match(response.headers.get("content-type"), /^image\/svg\+xml/);
    assert.equal(
      await response.text(),
      lock.replace('fill="#e4e4e4"', `fill="${color}"`),
    );
  }
  for (const route of ["/readiness/", "/plans/", "/checkout/"])
    assert.equal((await fetch(origin + route)).status, 404);
  assert.equal((await fetch(origin + "/%5c..%5ckeys")).status, 400);
  assert.equal(
    (await fetch(origin + "/", { method: "POST", body: "private-marker" }))
      .status,
    405,
  );
  const denied = await fetch(origin + "/checkout/?approved=true", {
    method: "POST",
    body: "private-marker",
  });
  assert.equal(denied.status, 503);
  assert.deepEqual(await denied.json(), {
    error: { code: "WEB_CHECKOUT_DISABLED" },
  });
  assert.ok(
    !(await (await fetch(origin + "/?secret=private-marker")).text()).includes(
      "private-marker",
    ),
  );
});

test("all localized privacy pages disclose Android analytics and its recipient", () => {
  const all = pages();
  for (const lang of languages) {
    const { privacy } = locales[lang].legal;
    const page = all.get(routeFor(lang, "/legal/privacy/"));
    const collection = privacy[1].paragraphs.find((item) => item.startsWith("2.7."));
    const recipient = privacy[3].paragraphs.find((item) => item.startsWith("4.4."));
    assert.match(collection, /Google Analytics for Firebase/, lang);
    assert.match(recipient, /Google.*2\.7/, lang);
    const renderedCollection = escape(collection).replaceAll(
      "PrettyLisaVPN",
      '<span class="product-name">PrettyLisaVPN</span>',
    );
    assert.ok(page.includes(renderedCollection), lang);
    assert.ok(page.includes(escape(locales[lang].legal.privacyUpdated)), lang);
    assert.notEqual(locales[lang].legal.privacyUpdated, locales[lang].legal.updated, lang);
    assert.ok(page.includes(escape(recipient)), lang);
    for (const key of legalKeys.filter((key) => key !== "privacy")) {
      const other = all.get(routeFor(lang, `/legal/${key}/`));
      assert.doesNotMatch(other, /Google Analytics for Firebase/, lang);
      assert.ok(other.includes(escape(locales[lang].legal.updated)), lang);
      assert.ok(!other.includes(escape(locales[lang].legal.privacyUpdated)), lang);
    }
  }
});

test("every website policy discloses website measurement separately from VPN traffic", () => {
  const built = pages();
  for (const lang of languages) {
    const { privacy } = locales[lang].legal;
    const collection = privacy[1].paragraphs.find((p) => p.startsWith("2.5."));
    const purposes = privacy[2].paragraphs.find((p) => p.startsWith("3.1."));
    const recipients = privacy[3].paragraphs.find((p) => p.startsWith("4.5."));
    const rendered = built.get(routeFor(lang, "/legal/privacy/"));
    for (const marker of ["Google Ads", "Google Tag Manager", "HttpOnly", "VPN"])
      assert.ok(collection.includes(marker) && rendered.includes(marker), `${lang}: ${marker}`);
    assert.match(collection, /Webvisor|Вебвизор/, lang);
    assert.match(purposes, /2\.5/, lang);
    assert.match(recipients, /Google.*(?:Yandex|Яндекс).*2\.5/, lang);
    assert.ok(rendered.includes(escape(recipients)), lang);
  }
});
