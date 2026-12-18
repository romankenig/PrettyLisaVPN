import { readFileSync } from "node:fs";
import {
  languages,
  languageFlags,
  platforms,
  legalKeys,
  routeFor,
} from "./structure.mjs";
import { website } from "./model.mjs";
import { indexableRoutes, publicOrigin } from "./seo.mjs";
import { portalCopy } from "./portal-copy.mjs";
import {
  referencePrices,
  referenceOriginalPrices,
  formatMonthlyPrice,
} from "./pricing.mjs";

export const locales = Object.fromEntries(
  languages.map((code) => [
    code,
    JSON.parse(
      readFileSync(new URL(`./locales/${code}.json`, import.meta.url), "utf8"),
    ),
  ]),
);
export const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const text = (value) =>
  escape(value).replaceAll(
    "PrettyLisaVPN",
    '<span class="product-name">PrettyLisaVPN</span>',
  );
const lines = (value) => text(value).replaceAll("\n", "<br>");
const languageFlag = (code) =>
  `<img src="/assets/flags/${languageFlags[code]}.svg" alt="" width="18" height="18">`;
const mail = "mailto:help@prettylisavpn.com";
const money = (minor, currency, lang) =>
  new Intl.NumberFormat(lang, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
function faqAnswer(lang, answer, links) {
  const targets = links.map((link) =>
    link === "support" ? mail : routeFor(lang, "/legal/payments/"),
  );
  let linkIndex = 0;
  const paragraphs = answer.split("\n\n").map(
    (paragraph) =>
      `<p>${paragraph
        .split(/(\[[^\]]+\])/)
        .map((part) => {
          if (!part.startsWith("[")) return text(part);
          const target = targets[linkIndex++];
          if (!target) throw new Error(`Unexpected FAQ link: ${lang}`);
          return `<a href="${target}">${text(part.slice(1, -1))}</a>`;
        })
        .join("")}</p>`,
  );
  if (linkIndex !== targets.length)
    throw new Error(`Missing FAQ link: ${lang}`);
  return `<div class="faq-answer">${paragraphs.join("")}</div>`;
}
const icons = {
  android:
    '<path d="m7 5-2-3m12 3 2-3M4 11a8 8 0 0 1 16 0v8H4Z"/><path d="M8 19v3m8-3v3M1 12v6m22-6v6"/><path d="M8 8h.01M16 8h.01"/>',
  windows:
    '<path d="M2 4 10 3v8H2Zm11-1 9-1v9h-9ZM2 14h8v8l-8-1Zm11 0h9v10l-9-1Z"/>',
  ios: '<rect x="6" y="1" width="12" height="22" rx="3"/><path d="M10 4h4m-3 16h2"/>',
  macos:
    '<rect x="4" y="3" width="16" height="13" rx="2"/><path d="M4 16 1 21h22l-3-5M9 20h6"/>',
  linux:
    '<path d="M9 11V6a3 3 0 0 1 6 0v5l4 7-3 3H8l-3-3Z"/><path d="m9 9 3 2 3-2M5 21H2m17 0h3"/>',
  "android-tv":
    '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M5 21l2-3m12 3-2-3M10 8l5 3-5 3Z"/>',
  chrome:
    '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 8h9M8.5 14 4 6m10 10-4 6"/>',
};
function icon(id) {
  return `<svg class="platform-icon" viewBox="0 0 24 26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[id]}</svg>`;
}
function screenshot(file, alt) {
  const android = file.startsWith("android");
  return `<img class="app-screen" src="/assets/screenshots/${file}.png" alt="${escape(alt)}" width="${android ? 1080 : 960}" height="${android ? 1920 : 640}" loading="lazy" decoding="async">`;
}
function devicePair(t) {
  return `<div class="device-pair"><div class="device-laptop"><div class="laptop-display">${screenshot("windows-home", t.screens.windows)}</div><div class="laptop-base" aria-hidden="true"></div></div><div class="device-phone">${screenshot("android-home", t.screens.android)}</div></div>`;
}
function shell(lang, route, content) {
  const t = locales[lang],
    home = routeFor(lang);
  const localizedRoute = routeFor(lang, route);
  const publicAnalytics = !/^\/(account|payment)(\/|$)/.test(route);
  const metrikaScript = publicAnalytics
    ? '<script src="/assets/yandex-metrika.js"></script>'
    : "";
  const metrikaFallback = publicAnalytics
    ? '<!-- Yandex.Metrika counter --><noscript><div><img src="/assets/yandex-noscript.gif" class="analytics-noscript" alt="" width="1" height="1"></div></noscript><!-- /Yandex.Metrika counter -->'
    : "";
  const searchMetadata = indexableRoutes.has(localizedRoute)
    ? `<link rel="canonical" href="${publicOrigin}${localizedRoute}">`
    : '<meta name="robots" content="noindex,nofollow">';
  return `<!doctype html><html lang="${lang === "zh" ? "zh-CN" : lang}"><head><meta charset="utf-8"><script src="/assets/google-tag.js"></script>${metrikaScript}<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escape(t.description)}">${searchMetadata}<meta name="theme-color" content="#2c016d"><title>PrettyLisaVPN</title><link rel="icon" href="/assets/favicon-light.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/style.css">${languages.map((code) => `<link rel="alternate" hreflang="${code === "zh" ? "zh-CN" : code}" href="https://prettylisavpn.com${routeFor(code, route)}">`).join("")}<script src="/assets/app.js" type="module"></script></head><body>${metrikaFallback}
  <a class="skip" href="#main">${text(t.nav.skip)}</a><header class="header wrap"><a class="brand" href="${home}" aria-label="PrettyLisaVPN — ${escape(t.nav.home)}"><img src="/assets/lock.svg" width="28" height="38" alt=""><span class="product-name">PrettyLisaVPN</span></a>
  <nav aria-label="${escape(t.nav.menu)}"><a href="${home}#features">${text(t.nav.features)}</a><a href="${home}#pricing">${text(t.nav.pricing)}</a><a href="${home}#download">${text(t.nav.download)}</a><a href="${home}#help">${text(t.nav.help)}</a><a href="#documents">${text(t.footer.documents)}</a></nav>
  <div class="header-actions"><a class="button header-login" href="${routeFor(lang, "/account/")}">${text(portalCopy[lang === "zh" ? "zh-CN" : lang].signIn)}</a><details class="language"><summary aria-label="${escape(t.nav.language)}">${languageFlag(lang)} ${lang} <span aria-hidden="true">⌄</span></summary><div>${languages.map((code) => `<a lang="${code}" hreflang="${code}" href="${routeFor(code, route)}" ${code === lang ? 'aria-current="true"' : ""}>${languageFlag(code)}${escape(locales[code].name)}</a>`).join("")}</div></details></div></header>
  <main id="main">${content}</main><footer class="footer wrap"><a class="brand" href="${home}"><img src="/assets/lock.svg" width="24" height="34" alt=""><span class="product-name">PrettyLisaVPN</span></a><nav class="legal-links" id="documents" aria-label="${escape(t.footer.documents)}">${legalKeys.map((key) => `<a href="${routeFor(lang, `/legal/${key}/`)}" class="document-button">${text(t.footer[key])}</a>`).join("")}</nav><div class="footer-bottom"><div class="footer-contacts"><a href="${mail}">help@prettylisavpn.com</a></div><small>© 2026 <span class="product-name">PrettyLisaVPN</span></small></div></footer></body></html>`;
}
function platformCard(lang, platform) {
  const t = locales[lang];
  return `<a class="platform-card ${(platform.file || platform.storeUrl) ? "" : "soon"}" href="${routeFor(lang, `/download/${platform.id}/`)}">${icon(platform.id)}<span><strong>${text(t.platforms.names[platform.id])}</strong><small>${text(t.platforms.descriptions[platform.id])}</small></span>${(platform.file || platform.storeUrl) ? "" : `<span class="platform-status">${text(t.platforms.soon)}</span>`}</a>`;
}
function prices(lang) {
  const p = locales[lang].pricing;
  return `<div class="price-options">${["RUB", "USD"].map((currency) => `<div class="price-option" data-currency="${currency}" ${currency === (lang === "ru" ? "RUB" : "USD") ? "" : "hidden"}><p class="currency-label">${text(p.currencies[currency])}</p><p class="price"><s data-reference-price="${currency}">${text(formatMonthlyPrice(referenceOriginalPrices[currency], currency, lang))}</s><strong data-price="${currency}">${text(formatMonthlyPrice(referencePrices[currency], currency, lang))}</strong></p><p class="price-period">${text(p.period)}</p><a class="button" aria-disabled="true" data-buy="${routeFor(lang, "/account/")}?currency=${currency}">${text(p.buy)}</a></div>`).join("")}</div>`;
}
function pricing(lang) {
  const p = locales[lang].pricing;
  return `<section class="pricing section wrap" id="pricing" data-pricing><div class="section-heading"><h2>${text(p.title)}</h2><p>${text(p.intro)}</p></div><div class="plans"><article class="plan premium-plan"><h3>premium ⭐</h3><p class="plan-description">${text(p.description)}</p><ul>${p.features.map((feature) => `<li>${text(feature)}</li>`).join("")}</ul><div class="currency-picker">${prices(lang)}</div></article><article class="plan free-plan"><h3>free 🕊️</h3><p class="free-price"><span data-free-currency="RUB" ${lang === "ru" ? "" : "hidden"}>${text(money(0, "RUB", lang))}</span><span data-free-currency="USD" ${lang === "ru" ? "hidden" : ""}>${text(money(0, "USD", lang))}</span></p><p>${text(p.free)}</p><ul>${p.freeFeatures.map((feature) => `<li>${text(feature)}</li>`).join("")}</ul><a class="button plan-action" href="${routeFor(lang, "/account/")}">${text(p.upgrade)}</a></article></div><aside class="demo-plan" data-demo-plan><div><h3>demo ⏳ · ${text(p.demo.title)}</h3><p>${text(p.demo.description)}</p><ul>${p.demo.features.map((feature) => `<li>${text(feature)}</li>`).join("")}</ul><p class="demo-upgrade">${text(p.demo.upgrade)}</p></div><a class="button plan-action" href="#download">${text(p.demo.button)}</a></aside><div class="purchase-details"><p>${text(p.terms)}</p></div></section>`;
}
function paymentNotice(lang) {
  const p = locales[lang].pricing;
  return `<aside class="payment-notice" id="payment-unavailable"><h2>${text(p.manage)}</h2><p>${text(p.terms)}</p><a class="button" href="${routeFor(lang, "/account/")}">${text(p.manage)}</a></aside>`;
}
function home(lang) {
  const t = locales[lang];
  return shell(
    lang,
    "/",
    `
  <section class="hero wrap"><h1>${lines(t.hero.title)}</h1><p class="lead">${text(t.hero.text)}</p><div class="actions"><a class="button" href="#download">${text(t.hero.button)}</a><a class="text-link" href="#features">${text(t.hero.link)} <span aria-hidden="true">↓</span></a></div></section>
  <section class="features section wrap" id="features"><div class="section-heading"><h2>${lines(t.features.title)}</h2></div><div class="feature-layout"><div class="feature-copy">${t.features.items.map((item, i) => `<article><span class="feature-number">0${i + 1}</span><div><h3>${text(item.title)}</h3><p>${text(item.text)}</p></div></article>`).join("")}</div>${devicePair(t)}</div></section>
  ${pricing(lang)}
  <section class="platforms-section" id="download"><div class="section wrap"><div class="section-heading"><h2><strong class="account-highlight">${text(t.platforms.account)}</strong> ${text(t.platforms.title)}</h2><p>${text(t.platforms.text)}</p></div><div class="platform-layout"><div class="platform-grid">${platforms.map((p) => platformCard(lang, p)).join("")}</div>${devicePair(t)}</div></div></section>
  <aside class="telegram-card wrap" aria-labelledby="telegram-title"><div class="telegram-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.5 3.6 18.2 20c-.2 1.1-.9 1.4-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.3L5.6 13.4.7 11.9c-1.1-.3-1.1-1.1.2-1.6L20.1 2.9c.9-.3 1.7.2 1.4.7Z"/></svg></div><div class="telegram-copy"><h2 id="telegram-title">${text(t.telegram.title)}</h2><p>${text(t.telegram.text)}</p></div><div class="telegram-actions"><span class="telegram-handle">@prettylisavpn</span><a class="button telegram-button" href="https://t.me/prettylisavpn">${text(t.telegram.button)}</a></div></aside>
  <section class="help section wrap" id="help"><div class="section-heading"><h2 class="faq-title">${text(t.help.title)}</h2></div><div class="help-layout"><div class="questions">${t.help.questions.map(({ q, a, links }) => `<details><summary>${text(q)}<span aria-hidden="true">+</span></summary>${faqAnswer(lang, a, links)}</details>`).join("")}</div><aside class="support-card"><img src="/assets/lock.svg" width="36" height="48" alt=""><h3>${text(t.help.contactTitle)}</h3><p>${text(t.help.contactText)}</p><a class="button" href="${mail}">${text(t.help.contactButton)}</a><a class="support-email" href="${mail}">help@prettylisavpn.com</a></aside></div></section>`,
  );
}
const chromeStoreButton = { ru: "установить из Chrome Web Store", en: "Install from Chrome Web Store", de: "Im Chrome Web Store installieren", fr: "Installer depuis le Chrome Web Store", es: "Instalar desde Chrome Web Store", zh: "从 Chrome 应用商店安装" };
function tvDownloads(d, file, sources) {
  function card(abi, title, filename, hint) {
    return `<div class="download-card"><h2>${title}</h2>
      ${hint ? `<p>${text(hint)}</p>` : ""}
      <a class="button" href="/downloads/${filename}" download>APK · ${abi} <span aria-hidden="true">↓</span></a>
      <div class="release-meta" data-release="android-tv" data-abi="${abi}" hidden>
        <p>${text(d.latest)} <strong data-version></strong> · <span data-size></span></p>
        <details><summary>${text(d.checksum)}</summary><code data-checksum></code></details>
      </div></div>`;
  }
  return `${card("arm64-v8a", "ARM64", file, d.tv.arm64)}
    ${card("armeabi-v7a", "ARM32", "android-tv-arm32.apk", d.tv.arm32)}
    <div class="tv-more"><details><summary>${text(d.tv.other)}</summary>
      <div class="download-options">${card("x86", "x86", "android-tv-x86.apk")}
        ${card("x86_64", "x86_64", "android-tv-x64.apk")}</div>
    </details>${sources}</div>`;
}

function download(lang, platform) {
  const t = locales[lang],
    d = t.download,
    name = t.platforms.names[platform.id];
  const route = `/download/${platform.id}/`;
  const sources =
    platform.file && platform.id !== "chrome"
      ? `<div class="source-links"><a href="/downloads/${platform.id}-sources.tar.gz" download>${text(d.sources)}</a>${platform.id === "windows" ? `<a href="/downloads/windows-licenses.txt">${text(d.licenses)}</a>` : ""}</div>`
      : "";
  const tv = platform.id === "android-tv";
  const choices = tv ? tvDownloads(d, platform.file, sources) : platform.storeUrl ? `<div class="download-card chrome-store-card"><div class="store-heading"><div class="store-emblem">${icon("chrome")}</div><div class="store-titles"><span class="store-label">Chrome Web Store</span><h2 class="product-name">PrettyLisaVPN</h2></div></div><a class="button" href="${escape(platform.storeUrl)}?hl=${lang}">${text(chromeStoreButton[lang])}</a></div>` : `<div class="download-card"><h2>${text(d.direct)}</h2>${platform.file ? `<p>${text(d.requirements[platform.id])}</p><a class="button" href="/downloads/${platform.file}" download>${text(d.file)} <span aria-hidden="true">↓</span></a><div class="release-meta" data-release="${platform.id}" hidden><p><span>${text(d.latest)}</span> <strong data-version></strong> · <span data-size></span></p><details><summary>${text(d.checksum)}</summary><code data-checksum></code></details></div>${sources}` : `<button class="button" disabled>${text(t.platforms.soon)}</button>`}</div>`;
  return shell(
    lang,
    route,
    `<div class="download-page wrap"><a class="back" href="${routeFor(lang)}#download">${text(d.other)}</a><div class="download-heading">${icon(platform.id)}<h1><span class="product-name">PrettyLisaVPN</span><br>${text(d.title)} ${text(name)}</h1><p class="lead">${text(tv ? d.tv.intro : platform.id === "chrome" ? d.chromeText : platform.file ? d.text : t.platforms.descriptions[platform.id])}</p></div><div class="download-options">${choices}</div>${
      platform.storeUrl ? "" : platform.file
        ? `<section class="setup"><h2>${text(d.setup)}</h2><ol>${(tv ? d.tv.steps : platform.id === "chrome" ? d.chromeSteps : d.steps).map((step) => `<li>${text(step)}</li>`).join("")}</ol></section>${tv || platform.id === "chrome" ? "" : `<figure class="download-screen ${platform.id === "android" ? "phone" : ""}">${screenshot(platform.id === "android" ? "android-home" : "windows-home", platform.id === "android" ? t.screens.android : t.screens.windows)}</figure>`}`
        : `<p class="upcoming-copy">${text(d.upcoming)}</p><div class="alternative-platforms">${platforms
            .filter((p) => p.file || p.storeUrl)
            .map((p) => platformCard(lang, p))
            .join("")}</div>`
    }${platform.storeUrl ? "" : `<p class="download-help"><a href="${routeFor(lang)}#help">${text(d.help)}</a></p>`}</div>`,
  );
}
function legalDocument(lang, key) {
  const t = locales[lang];
  const legalText = (value) =>
    text(value).replaceAll(
      "help@prettylisavpn.com",
      `<a href="${mail}">help@prettylisavpn.com</a>`,
    );
  const paragraphs = (items) =>
    items
      .map((paragraph) => {
        const [lead, ...list] = paragraph.split("\n");
        return `<p>${legalText(lead)}</p>${list.length ? `<ul class="document-list">${list.map((item) => `<li>${legalText(item)}</li>`).join("")}</ul>` : ""}`;
      })
      .join("");
  const document = t.legal[key];
  if (typeof document[0] === "string") return paragraphs(document);
  return `${key === "privacy" ? paragraphs([t.legal.privacyIntro]) : ""}<nav class="document-contents" aria-label="${escape(t.legal.contents)}"><h2>${text(t.legal.contents)}</h2><ol>${document.map((section, index) => `<li><a href="#section-${index + 1}">${text(section.title)}</a></li>`).join("")}</ol></nav>${document.map((section, index) => `<section class="document-section" aria-labelledby="section-${index + 1}"><h2 id="section-${index + 1}">${index + 1}. ${text(section.title)}</h2>${paragraphs(section.paragraphs)}</section>`).join("")}`;
}
export function pages() {
  const result = new Map();
  for (const lang of languages) {
    const t = locales[lang];
    result.set(routeFor(lang), home(lang));
    for (const platform of platforms)
      result.set(
        routeFor(lang, `/download/${platform.id}/`),
        download(lang, platform),
      );
    for (const key of legalKeys) {
      const route = `/legal/${key}/`;
      result.set(
        routeFor(lang, route),
        shell(
          lang,
          route,
          `<article class="legal-page wrap"><a class="back" href="${routeFor(lang)}">${text(t.nav.home)}</a><h1>${text(t.footer[key])}</h1><p class="document-date">${text(key === "privacy" ? t.legal.privacyUpdated : t.legal.updated)}</p>${key === "payments" ? paymentNotice(lang) : ""}${legalDocument(lang, key)}</article>`,
        ),
      );
    }
    result.set(
      routeFor(lang, "/404/"),
      shell(
        lang,
        "/404/",
        `<section class="not-found wrap"><h1>${text(t.notFound.title)}</h1><p>${text(t.notFound.text)}</p><a class="button" href="${routeFor(lang)}">${text(t.nav.home)}</a></section>`,
      ),
    );
  }
  for (const lang of languages) {
    for (const route of [
      "/account/",
      "/account/unavailable/",
      "/account/success/",
      "/account/failure/",
    ]) {
      result.set(
        routeFor(lang, route),
        shell(
          lang,
          route,
          `<section class="portal wrap" data-portal aria-live="polite"><h1>${text(locales[lang].pricing.manage)}</h1><p>${text(locales[lang].pricing.loading)}</p></section>`,
        ),
      );
    }
  }
  return result;
}
