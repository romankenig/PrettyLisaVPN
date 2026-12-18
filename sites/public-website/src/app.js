import { initHeaderSession } from "./header-session.mjs";
import { releaseMetadata } from "./downloads.mjs";
import {
  cachedPrices,
  browserCheckoutContext,
  checkoutAvailable,
  savePublicPrices,
  acquisitionPrices,
  acquisitionReferencePrices,
  formatMonthlyPrice,
} from "./pricing.mjs";

initHeaderSession();

// Attribution for this checkout tab only. Never store the landing URL.
const offerSource = new URLSearchParams(location.search).get("utm_source");
if (offerSource && /^[a-zA-Z0-9_-]{1,64}$/.test(offerSource)) {
  try { sessionStorage.setItem("prettylisa.source", offerSource.toLowerCase()); } catch {}
}
// Carry a public promotion into this tab's checkout. It never authorizes payment.
const promo = new URLSearchParams(location.hash.slice(1)).get("promo") ?? new URLSearchParams(location.search).get("promo");
if (promo && /^[a-zA-Z0-9_-]{3,32}$/.test(promo)) {
  try {
    sessionStorage.setItem("prettylisa.promo", JSON.stringify({code:promo.toUpperCase(),at:Date.now()}));
  } catch { /* Manual entry remains available. */ }
}

const favicon = document.querySelector('link[rel="icon"]');
if (favicon) {
  const theme = matchMedia("(prefers-color-scheme: dark)");
  const updateFavicon = () => {
    favicon.href = `/assets/favicon-${theme.matches ? "dark" : "light"}.svg`;
  };
  updateFavicon();
  theme.addEventListener("change", updateFavicon);
}

const pricing = document.querySelector("[data-pricing]");
if (pricing) {
  const context = await browserCheckoutContext();
  const allowed = checkoutAvailable(context);
  const currency = allowed ? "RUB" : "USD";
  for (const node of pricing.querySelectorAll("[data-currency], [data-free-currency]"))
    node.hidden = (node.dataset.currency ?? node.dataset.freeCurrency) !== currency;
  for (const link of pricing.querySelectorAll("[data-buy]")) {
    link.setAttribute("aria-disabled", String(!allowed));
    if (allowed) link.href = link.dataset.buy;
    else link.removeAttribute("href");
  }
  let storage;
  try {
    storage = localStorage;
  } catch {
    /* Private mode may block storage. */
  }
  const render = ({ prices, original }) => {
    for (const node of pricing.querySelectorAll("[data-price]")) {
      const currency = node.dataset.price;
      node.textContent = formatMonthlyPrice(
        prices[currency],
        currency,
        document.documentElement.lang,
      );
    }
    for (const node of pricing.querySelectorAll("[data-reference-price]")) {
      const currency = node.dataset.referencePrice;
      node.hidden = original[currency] == null;
      node.textContent = node.hidden
        ? ""
        : formatMonthlyPrice(
            original[currency],
            currency,
            document.documentElement.lang,
          );
    }
  };
  const saved = cachedPrices(storage);
  if (saved) render(saved);
  fetch("/api/billing/catalog", {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((value) => {
      const prices = acquisitionPrices(value);
      if (!prices) return;
      render({ prices, original: acquisitionReferencePrices(value) });
      savePublicPrices(storage, value);
    })
    .catch(() => {
      /* Keep last known public prices or the approved reference prices. */
    });
}

const language = document.querySelector(".language");
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && language?.open) {
    language.open = false;
    language.querySelector("summary").focus();
  }
});
document.addEventListener("click", (event) => {
  if (language?.open && !language.contains(event.target)) language.open = false;
});
const releases = document.querySelectorAll("[data-release]");
if (releases.length) {
  fetch("/downloads/index.json", {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((index) => {
      for (const release of releases) {
        const metadata = releaseMetadata(
          index,
          release.dataset.release,
          document.documentElement.lang,
          release.dataset.abi,
        );
        if (!metadata) continue;
        release.querySelector("[data-version]").textContent = metadata.version;
        release.querySelector("[data-size]").textContent = metadata.size;
        release.querySelector("[data-checksum]").textContent = metadata.sha256;
        release.hidden = false;
      }
    })
    .catch(() => {
      /* The direct download stays usable without optional metadata. */
    });
}

const portal = document.querySelector("[data-portal]");
if (portal)
  import("./portal.mjs").then(({ mountPortal }) => mountPortal(portal));
