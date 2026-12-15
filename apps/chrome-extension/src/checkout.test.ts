import { expect, it } from "vitest";
import { offerCurrency } from "./checkout";
it("recomputes the currency on language changes", () => {
  expect(["ru", "en", "fr", "es", "zh", "de", "ru"].map(offerCurrency)).toEqual(
    ["RUB", "USD", "USD", "USD", "USD", "USD", "RUB"],
  );
});
