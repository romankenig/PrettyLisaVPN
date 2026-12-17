export interface NativeCard {
  id: string;
  amount_minor: number;
  currency: "RUB" | "USD";
  titles: Record<string, string>;
  recommended: boolean;
}

export function nativeCards(value: unknown): NativeCard[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (card): card is NativeCard =>
      card &&
      typeof card.id === "string" &&
      /^[a-f0-9]{32}\.\d{1,9}\.\d{1,13}\.(RUB|USD)$/.test(card.id) &&
      card.id.endsWith("." + card.amount_minor + "." + card.currency) &&
      Number.isSafeInteger(card.amount_minor) &&
      card.amount_minor > 0 &&
      card.amount_minor <= 1e12 &&
      typeof card.recommended === "boolean" &&
      typeof card.titles?.en === "string" &&
      Object.values(card.titles).every(
        (v) => typeof v === "string" && v.length <= 128,
      ),
  );
}
