import { useState } from "react";
import type { NativeCard } from "./nativeCards";
import "./packages.css";

export function PackagePicker({
  cards,
  language,
  disabled,
  previewOnly,
  label,
  unavailable,
  onPay,
}: {
  cards: NativeCard[];
  language: string;
  disabled: boolean;
  previewOnly: boolean;
  label: string;
  unavailable: string;
  onPay: (id: string) => void;
}) {
  const [id, select] = useState("");
  const [usd, setUsd] = useState(false);
  const preview = previewOnly || (usd && cards.every((c) => c.usd_preview));
  const selected =
    cards.find((c) => c.id === id) ??
    cards.find((c) => c.recommended) ??
    cards[0];
  if (!selected) return null;
  const currency = preview ? "USD" : selected.currency;
  const rate =
    (
      {
        ru: "в месяц",
        en: "per month",
        de: "pro Monat",
        fr: "par mois",
        es: "al mes",
        zh: "每月",
      } as Record<string, string>
    )[language] ?? "per month";
  const money = (minor: number, monthly = false) =>
    new Intl.NumberFormat(language, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits:
        monthly && currency === "USD"
          ? 1
          : currency === "RUB" && minor % 100 === 0
            ? 0
            : 2,
      maximumFractionDigits: monthly && currency === "USD" ? 1 : 2,
    }).format(minor / 100);
  return (
    <div className="package-picker">
      {!previewOnly && cards.every((c) => c.usd_preview) && (
        <div className="package-currencies">
          {["RUB", "USD"].map((code) => (
            <button
              type="button"
              key={code}
              aria-pressed={currency === code}
              onClick={() => setUsd(code === "USD")}
            >
              {code}
            </button>
          ))}
        </div>
      )}
      {cards.map((card) => {
        const price = preview ? card.usd_preview : card;
        if (!price) return null;
        return (
          <label key={card.id} className="native-package">
            <input
              type="radio"
              name="native-package"
              checked={selected.id === card.id}
              disabled={disabled}
              onChange={() => select(card.id)}
            />
            <span>
              <b>{card.titles[language] ?? card.titles.en}</b>
              {price.original_amount_minor && (
                <del>{money(price.original_amount_minor)}</del>
              )}{" "}
              {money(price.amount_minor)}
            </span>
            {price.monthly_minor && (
              <strong>
                {money(price.monthly_minor, true)}
                <small>{rate}</small>
              </strong>
            )}
          </label>
        );
      })}
      {preview ? (
        <p role="status">{unavailable}</p>
      ) : (
        <button
          type="button"
          className="package-pay"
          disabled={disabled}
          onClick={() => onPay(selected.id)}
        >
          {label} · {money(selected.amount_minor)}
        </button>
      )}
    </div>
  );
}
