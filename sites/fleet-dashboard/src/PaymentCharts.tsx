import { useState } from "react";
import AnalyticsChart from "./AnalyticsChart";
import { paymentSeries, type Currency, type PaymentHistory } from "./payments";

const definition = "Первая — первая успешная оплата аккаунта за всю сохранённую историю, независимо от валюты, периода и фильтра тарифа. Все последующие оплаты, включая автоматические списания, — повторные. Считаются платежи, а не уникальные плательщики. Тестовые аккаунты, sandbox, неуспешные операции и действия без списания исключены. День — дата подтверждения и применения оплаты сервером, GMT+3. Фильтр тарифа относится к купленному тарифу.";

export default function PaymentCharts({ data }: { data?: PaymentHistory }) {
  const [currency, setCurrency] = useState<Currency>("RUB");
  if (!data) return <section className="panel"><h2>Оплаты</h2><p>Статистика оплат пока недоступна на сервере. Это не означает отсутствие оплат.</p></section>;
  const dates = data.points.map(point => point.date);
  return <>
    <AnalyticsChart title="Количество оплат" dates={dates} series={paymentSeries(data)} partialDate={data.partial_date} fractionDigits={0} explanation={definition} />
    <AnalyticsChart title={`Сумма оплат · ${currency === "RUB" ? "₽" : "$"}`} dates={dates} series={paymentSeries(data, currency)} partialDate={data.partial_date} unit={currency === "RUB" ? " ₽" : " $"} fractionDigits={2}
      controls={<div className="chart-switch" role="group" aria-label="Валюта оплат">{(["RUB", "USD"] as const).map(value => <button key={value} aria-pressed={currency === value} onClick={() => setCurrency(value)}>{value === "RUB" ? "Рубли · ₽" : "Доллары · $"}</button>)}</div>}
      explanation={`${definition} Суммы до комиссий и без вычитания возвратов: это объём успешных оплат, не чистый доход. Рубли и доллары показываются отдельно, без конвертации. Обновление раз в минуту; текущий день неполный.`} />
  </>;
}
