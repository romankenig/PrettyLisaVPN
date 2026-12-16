export interface Package {
  months: number;
  RUB: number;
  USD: number;
  recommended: boolean;
}
export interface Promo {
  code: string;
  percent: number;
  fixed: number;
  currency: "RUB" | "USD" | null;
  months: number[];
  limit: number;
  per_account: number;
  first_only: boolean;
  automatic: boolean;
}
export interface Arm {
  name: string;
  weight: number;
  packages: Package[];
  promos: Promo[];
  confirm_payment: boolean;
  routes: string[];
}
export interface Draft {
  name: string;
  starts: string;
  ends: string;
  audience: "first" | "repeat" | "all";
  countries: string[];
  emails?: string[] | null;
  variants: Arm[];
}
export interface Metric {
  variant: number;
  day: string;
  monthly?: number;
  seen: number;
  started: number;
  buyers: number;
  payments: number;
  revenue: number;
  discount: number;
  uses: number;
}
export interface Experiment {
  id: string;
  document: Draft;
  published: string | null;
  stopped: string | null;
  codes: {
    code: string;
    variant: number;
    pending: number;
    paid: number;
    revenue: number;
  }[];
  stats: Metric[];
  days: Metric[];
}
export function status(item: Experiment, now = Date.now()) {
  if (item.stopped) return "Остановлен";
  if (!item.published) return "Черновик";
  if (Date.parse(item.document.ends) <= now) return "Завершён";
  return Date.parse(item.document.starts) > now ? "Запланирован" : "Идёт";
}
export const rub = (minor: number) =>
  new Intl.NumberFormat("ru", { style: "currency", currency: "RUB" }).format(
    minor / 100,
  );
export function metrics(m?: Metric) {
  const rate = m?.seen ? m.buyers / m.seen : null;
  const margin =
    rate !== null && m
      ? (1.96 *
          Math.sqrt(
            (rate * (1 - rate)) / m.seen + 3.8416 / (4 * m.seen ** 2),
          )) /
        (1 + 3.8416 / m.seen)
      : 0;
  const center =
    rate !== null && m
      ? (rate + 3.8416 / (2 * m.seen)) / (1 + 3.8416 / m.seen)
      : 0;
  const pct = (n: number) => (n * 100).toFixed(2) + "%";
  return {
    rate: rate === null ? "—" : pct(rate),
    range:
      rate === null
        ? "—"
        : pct(Math.max(0, center - margin)) +
          " – " +
          pct(Math.min(1, center + margin)),
    average: m?.payments ? rub(m.revenue / m.payments) : "—",
    perUser: m?.seen ? rub(m.revenue / m.seen) : "—",
  };
}
export function parseEmails(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,;\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export function emailError(emails: Draft["emails"]): string {
  if (emails == null) return "";
  if (!emails.length) return "Укажите хотя бы один email.";
  if (emails.length > 100) return "Можно указать до 100 адресов.";
  if (emails.some((s) => !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(s)))
    return "Проверьте адреса и разделите их запятыми или переносами строк.";
  return "";
}

export function emailScope(emails: Draft["emails"]): string {
  return emails == null
    ? "Без ограничения по email"
    : "Только указанные email (" + emails.length + ")";
}

export function newArm(name: string): Arm {
  return {
    name,
    weight: 100,
    packages: [{ months: 1, RUB: 0, USD: 0, recommended: false }],
    promos: [],
    routes: ["SBP"],
    confirm_payment: false,
  };
}
