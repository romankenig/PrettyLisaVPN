import { beforeEach, expect, it } from "vitest";
import { createBillingClient } from "../billing/client";
import {
  initialBillingCountry,
  rememberHomeCountry,
} from "../billing/preferences";
import { languagePreference } from "../i18n/language";

beforeEach(() => {
  localStorage.clear();
  languagePreference.choose("en");
});

it("keeps the initial direct country across later country observations", () => {
  rememberHomeCountry(null);
  rememberHomeCountry("invalid");
  expect(initialBillingCountry()).toBeNull();
  rememberHomeCountry("RU");
  rememberHomeCountry("DE");
  expect(initialBillingCountry()).toBe("RU");
});

it("sends selected app language and initial country in the authenticated body", async () => {
  rememberHomeCountry("RU");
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
  expect(body).toEqual({ language: "en", initial_country: "RU" });
});
