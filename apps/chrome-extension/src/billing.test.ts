import { describe, expect, it } from "vitest";
import { parseBilling, portalURL } from "./billing";

it("allows only the fixed billing portal with a one-time fragment", () => {
  const url = "https://prettylisavpn.com/account/#handoff=" + "a".repeat(43);
  expect(portalURL({ url })).toBe(url);
  for (const value of [
    url.replace(".com", ".com.evil.test"),
    url.replace("#", "?"),
    url + "&redirect=evil",
    "javascript:alert(1)",
  ])
    expect(() => portalURL({ url: value })).toThrow("PAYMENT_URL_NOT_ALLOWED");
});

const active = {
  plan: "PREMIUM",
  status: "ACTIVE",
  paid_until: "2027-01-01T00:00:00Z",
  auto_renew: true,
  current_price: { amount_minor: 12345, currency: "RUB" },
  next_charge_at: "2027-01-01T00:00:00Z",
  next_charge_price: { amount_minor: 12345, currency: "RUB" },
  payment_method: {
    label: "Visa •••• 4242",
    kind: "CARD",
    card_brand: "visa",
    card_last4: "4242",
  },
  offers: [],
};
describe("billing presentation", () => {
  it("shows cancellation only when the live server permits it and hides it after cancellation", () => {
    const value = {
      ...active,
      provider_mode: "LIVE",
      payment_operations_available: true,
      actions: ["CANCEL"],
    };
    expect(parseBilling(value).canCancel).toBe(true);
    for (const changed of [
      { actions: ["SUBSCRIBE"], new_contract_required: true },
      { provider_mode: "SANDBOX" },
      { payment_operations_available: false },
      { pending_operation_id: "pending" },
    ]) {
      expect(parseBilling({ ...value, ...changed }).canCancel).toBe(false);
    }
  });
  it("uses the verified masked summary and authoritative contract price", () => {
    const value = parseBilling(active);
    expect(value.method).toBe("Visa •••• 4242");
    expect(value.next_charge_price).toEqual(value.current_price);
    expect(value).not.toHaveProperty("payment_method.reference");
  });
  it("never displays raw card data or an invented schedule", () => {
    for (const update of [
      {
        payment_method: {
          ...active.payment_method,
          label: "4242 4242 4242 4242",
        },
      },
      {
        payment_method: {
          ...active.payment_method,
          card_last4: "4242424242424242",
        },
      },
      { payment_method: { ...active.payment_method, kind: "SBP" } },
      { auto_renew: false },
      { next_charge_at: null },
      { next_charge_price: { amount_minor: 54321, currency: "RUB" } },
    ])
      expect(() => parseBilling({ ...active, ...update })).toThrow(
        "INVALID_BILLING_RESPONSE",
      );
  });
});

it("carries explicit Chrome payment/cancellation intent only to an approved handoff URL", async () => {
  const { portalEntryURL } = await import("./billing");
  const { target } = await import("./deployment");
  const url = target.website + "/account/#handoff=" + "a".repeat(43);
  expect(portalEntryURL(url, "pay")).toBe(url + "&action=pay&client=chrome");
  expect(portalEntryURL(url, "cancel")).toBe(
    url + "&action=cancel&client=chrome",
  );
  expect(() => portalEntryURL("https://evil.example/account/", "pay")).toThrow(
    "PAYMENT_URL_NOT_ALLOWED",
  );
});

it("keeps the selected package bound to its amount", () => {
  const id = "a".repeat(32) + ".1.99900.RUB";
  const card = {
    id,
    currency: "RUB",
    amount_minor: 99900,
    titles: { en: "3 months", ru: "3 месяца" },
    recommended: true,
  };
  expect(
    parseBilling({
      ...active,
      auto_renew: false,
      next_charge_at: null,
      next_charge_price: null,
      cards: [card, { ...card, amount_minor: 10 }],
    }).cards,
  ).toEqual([card]);
});
