import { beforeEach, expect, it } from "vitest";
import { createBillingClient } from "../billing/client";
import { offerCurrency } from "../billing/preferences";
import { languagePreference } from "../i18n/language";

beforeEach(() => {
  localStorage.clear();
  languagePreference.choose("en");
});

it("ignores stale country and follows language changes", () => {
  localStorage.setItem("prettylisavpn:country-before-vpn", "RU");
  expect(offerCurrency("en")).toBe("USD");
  expect(offerCurrency("ru")).toBe("RUB");
});

it("sends selected language without a country hint", async () => {
  let body: unknown;
  const url =
    "https://test.prettylisavpn.com/account/#handoff=" + "a".repeat(43);
  const client = createBillingClient(
    "https://api.test.prettylisavpn.com",
    async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ url }), { status: 200 });
    },
    1000,
  );
  expect(await client.portal!("test-token", new AbortController().signal)).toBe(
    url,
  );
  expect(body).toEqual({ language: "en", initial_country: null });
});
