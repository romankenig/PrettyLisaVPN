export async function browserCheckoutContext() {
  let country = null;
  try {
    country = localStorage.getItem("prettylisa.initial-country");
  } catch {
    /* Optional. */
  }
  if (!/^[A-Z]{2}$/.test(country ?? "")) {
    country = null;
    try {
      const response = await fetch("https://ipinfo.io/json", {
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      });
      const value = response.ok ? await response.json() : null;
      if (
        typeof value?.country === "string" &&
        /^[A-Z]{2}$/.test(value.country)
      ) {
        country = value.country;
        try {
          localStorage.setItem("prettylisa.initial-country", country);
        } catch {
          /* Optional. */
        }
      }
    } catch {
      /* An unknown location never grants a Russian route. */
    }
  }
  return { language: document.documentElement.lang, initial_country: country };
}

export function checkoutAvailable(context) {
  return context?.language?.split("-")[0] === "ru" || context?.initial_country === "RU";
}

// The public catalog is informational. Checkout must quote the authenticated account again.
export function acquisitionPrices(value) {
  const offer = value?.offers?.length === 1 ? value.offers[0] : null;
  if (!offer || offer.plan !== "PREMIUM" || offer.period !== "MONTH")
    return null;
  const result = {};
  for (const currency of ["RUB", "USD"]) {
    const price = offer.prices?.[currency]?.amount_minor;
    if (!Number.isSafeInteger(price) || price <= 0 || price > 1e12) return null;
    result[currency] = price;
  }
  return result;
}

export function acquisitionReferencePrices(value) {
  const prices = acquisitionPrices(value);
  if (!prices) return {};
  return Object.fromEntries(
    Object.entries(prices).flatMap(([currency, current]) => {
      const original = value.offers[0].prices[currency].original_amount_minor;
      return Number.isSafeInteger(original) &&
        original > current &&
        original <= 1e12
        ? [[currency, original]]
        : [];
    }),
  );
}

export function formatMonthlyPrice(amount, currency, language) {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: amount % 100 ? 2 : 0,
  }).format(amount / 100);
}

// Display only: no offer IDs, revisions, actions, entitlements or payment authority.
export const referencePrices = Object.freeze({ RUB: 39900, USD: 500 });
export const referenceOriginalPrices = Object.freeze({ RUB: 49900, USD: 700 });

// Presentation never grants payment authority. Only a fresh account offer and
// explicit live capabilities can continue into the existing server checkout.
export function purchasePresentation(
  overview,
  selectedCurrency,
  saved,
  stale = false,
  context = null,
) {
  const validAmount = (value) =>
    Number.isSafeInteger(value) && value > 0 && value <= 1e12;
  const action = overview?.new_contract_required ? "SUBSCRIBE" : "RENEW";
  const allowed = checkoutAvailable(context);
  const currency = allowed ? "RUB" : "USD";
  const contract = action === "RENEW" && overview?.current_price?.currency === currency && overview.current_price;
  const sbp = overview?.payment_routes?.find((route) => route.id === "SBP");
  const oneTime =
    sbp?.currencies?.includes("RUB") &&
    !sbp?.recurring_currencies?.includes("RUB");
  const offer = overview?.offers?.find((item) =>
    validAmount(item.prices?.[currency]?.amount_minor),
  );
  const quoted = contract?.amount_minor ?? offer?.prices[currency].amount_minor;
  const reference = stale || !validAmount(quoted);
  const amount = validAmount(contract?.amount_minor)
    ? contract.amount_minor
    : !reference
      ? quoted
      : (saved?.prices[currency] ?? referencePrices[currency]);
  const original = contract
    ? null
    : reference
      ? (saved?.original[currency] ?? referenceOriginalPrices[currency])
      : offer?.prices[currency].original_amount_minor;
  const canPay =
    allowed &&
    !reference &&
    !!offer?.id &&
    !!overview?.revision &&
    overview.provider_mode === "LIVE" &&
    overview.payment_operations_available === true &&
    overview.actions?.includes(action) &&
    currency === "RUB" &&
    offer.prices[currency].amount_minor === amount &&
    overview.payment_routes?.some(
      (route) =>
        route.id === "SBP" &&
        route.currencies?.includes(currency) &&
        (route.recurring_currencies?.includes(currency) ||
          context?.language?.split("-")[0] === "ru" ||
          context?.initial_country === "RU"),
    );
  return {
    action,
    oneTime: !!oneTime,
    recurring: !!overview?.payment_routes
      ?.find((route) => route.id === "SBP")
      ?.recurring_currencies?.includes(currency),
    offer,
    currency,
    amount,
    original: validAmount(original) && original > amount ? original : null,
    reference,
    canPay: !!canPay,
    contract: !!contract,
  };
}
export const priceCacheKey = "prettylisa.public-prices.v1";
const maxAge = 7 * 24 * 60 * 60 * 1000;

export function cachedPrices(storage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(priceCacheKey));
    if (
      !Number.isSafeInteger(saved?.at) ||
      saved.at > now ||
      now - saved.at > maxAge
    )
      return null;
    const catalog = {
      offers: [{ plan: "PREMIUM", period: "MONTH", prices: saved.prices }],
    };
    const prices = acquisitionPrices(catalog);
    return prices
      ? { prices, original: acquisitionReferencePrices(catalog) }
      : null;
  } catch {
    return null;
  }
}

export function savePublicPrices(storage, catalog, now = Date.now()) {
  const prices = acquisitionPrices(catalog);
  if (!prices) return;
  const original = acquisitionReferencePrices(catalog);
  try {
    storage.setItem(
      priceCacheKey,
      JSON.stringify({
        at: now,
        prices: Object.fromEntries(
          Object.entries(prices).map(([currency, amount_minor]) => [
            currency,
            {
              amount_minor,
              original_amount_minor: original[currency] ?? null,
            },
          ]),
        ),
      }),
    );
  } catch {
    /* Storage is optional; display and checkout do not depend on it. */
  }
}
