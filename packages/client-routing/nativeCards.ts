interface DisplayPrice {
  amount_minor: number;
  original_amount_minor?: number | null;
  monthly_minor?: number | null;
}

function validPrice(p: DisplayPrice) {
  const valid = (v: number) => Number.isSafeInteger(v) && v > 0 && v <= 1e12;
  return (
    valid(p.amount_minor) &&
    (p.original_amount_minor == null ||
      (valid(p.original_amount_minor) &&
        p.original_amount_minor > p.amount_minor)) &&
    (p.monthly_minor == null || valid(p.monthly_minor))
  );
}

export interface NativeCard extends DisplayPrice {
  term?: number;
  usd_preview?: DisplayPrice | null;
  id: string;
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
      validPrice(card) &&
      (card.term == null ||
        (Number.isSafeInteger(card.term) && card.term >= 0)) &&
      (card.usd_preview == null ||
        (card.currency === "RUB" && validPrice(card.usd_preview))) &&
      typeof card.recommended === "boolean" &&
      typeof card.titles?.en === "string" &&
      Object.values(card.titles).every(
        (v) => typeof v === "string" && v.length <= 128,
      ),
  );
}

export function visibleCards(cards: NativeCard[] = [], currency: string) {
  const local = cards.filter((card) => card.currency === currency);
  return (
    local.length || currency !== "USD"
      ? local
      : cards.filter((card) => card.usd_preview)
  ).sort((a, b) => (b.term ?? 0) - (a.term ?? 0));
}
