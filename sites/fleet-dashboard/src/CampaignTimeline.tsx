import { useState } from "react";
import type { CampaignTimelineData } from "./campaigns";
import { campaignChart, elapsedLabel } from "./campaignChart";

const date = (at: string) => new Date(at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });

export default function CampaignTimeline({ data, audience, capturedAt }: { data: CampaignTimelineData | null | undefined; audience?: number | null; capturedAt?: string | null }) {
  const [position, setPosition] = useState<number | null>(null);
  if (!data) return <p className="muted">График появится после публикации рассылки. Если она уже опубликована, обновите статистику после обновления сервера.</p>;
  const chart = campaignChart(data, audience);
  const index = Math.min(position ?? data.points.length - 1, data.points.length - 1);
  const point = data.points[index];
  return <section className="campaign-timeline" aria-label="Динамика рассылки">
    <h3>Накопление показов и подтверждений</h3>
    <p>Аудитория при запуске: <strong>{audience ?? "Нет данных"}</strong>{capturedAt && <> · Зафиксировано {date(capturedAt)} GMT+3</>}. Это размер подходящей аудитории по известным версиям активных устройств, а не число доставок. Позднее состав получателей может измениться.</p>
    <p className="muted">От запуска {date(data.starts_at)} до {data.ends_at ? date(data.ends_at) : date(data.observed_until) + " (бессрочно)"}. GMT+3.</p>
    <p>Уникальные аккаунты, нарастающим итогом. Тестовые отправки исключены. Показы учитываются по выдачам API. Подтверждено — целевые нажатия, а не закрытия. Старые клиенты и прежние закрытия не включены в подтверждения.</p>
    {!point ? <p>Рассылка ещё не запущена. Данных для графика пока нет.</p> : <>
      <div className="campaign-chart-legend">{audience != null && <span style={{ color: "#b45309" }}>┄ Аудитория: {audience}</span>}<span className="campaign-delivered">━ Показы</span>{point.acted != null ? <span className="campaign-acknowledged">┄ Подтверждено</span> : <span>Сервер ещё не предоставляет статистику целевых нажатий.</span>}</div>
      <svg viewBox="0 0 800 280" role="img" aria-label="Накопительный график уникальных аккаунтов по времени с запуска">
        {[0, 0.5, 1].map(fraction => <g key={fraction}><line x1="64" x2="776" y1={230 - fraction * 200} y2={230 - fraction * 200} className="campaign-chart-grid" /><text x="55" y={235 - fraction * 200} textAnchor="end">{Math.round(chart.maximum * fraction)}</text></g>)}
        {[0, 0.5, 1].map(fraction => <text key={fraction} x={64 + fraction * 712} y="257" textAnchor={fraction === 0 ? "start" : fraction === 1 ? "end" : "middle"}>{elapsedLabel(chart.duration * fraction)}</text>)}
        <text x="64" y="16">Аккаунты</text>
        {audience != null && <line x1="64" x2="776" y1={chart.y(audience)} y2={chart.y(audience)} stroke="#b45309" strokeWidth="2" strokeDasharray="8 5"><title>Аудитория при запуске: {audience}</title></line>}
        <path d={chart.delivered} className="campaign-chart-delivered" />
        {chart.acknowledged && <path d={chart.acknowledged} className="campaign-chart-acknowledged" />}
        {data.points.map(item => <g key={item.at}>
          <circle cx={chart.x(item.at)} cy={chart.y(item.delivered)} r="3" className="campaign-chart-delivered"><title>{date(item.at)} · Показы: {item.delivered}</title></circle>
          {item.acted != null && <circle cx={chart.x(item.at)} cy={chart.y(item.acted)} r="3" className="campaign-chart-acknowledged"><title>{date(item.at)} · Подтверждено: {item.acted}</title></circle>}
        </g>)}
        <line x1={chart.x(point.at)} x2={chart.x(point.at)} y1="30" y2="230" className="campaign-chart-cursor" />
      </svg>
      <label>Момент времени<input type="range" min={0} max={data.points.length - 1} value={index} onChange={event => setPosition(Number(event.target.value))} aria-valuetext={`${date(point.at)}: показы ${point.delivered}, подтверждено ${point.acted ?? "нет данных"}`} /></label>
      <p aria-live="polite">{date(point.at)} GMT+3 · Показы: <strong>{point.delivered}</strong> · Подтверждено: <strong>{point.acted ?? "Нет данных"}</strong></p>
      <details><summary>Данные графика в таблице</summary><div className="campaign-table"><table><thead><tr><th>Время, GMT+3</th><th>Показы</th><th>Подтверждено</th></tr></thead><tbody>{data.points.map(item => <tr key={item.at}><td>{date(item.at)}</td><td>{item.delivered}</td><td>{item.acted ?? "Нет данных"}</td></tr>)}</tbody></table></div></details>
    </>}
    <p className="muted">Обновлено: {date(data.generated_at)} GMT+3. Точки каждый час от запуска и на конец наблюдения показывают накопленный итог. Между точками — линейная интерполяция; точное время отдельных событий она не показывает. Будущие значения не прогнозируются. Новые целевые нажатия учитываются только до завершения или отзыва кампании.</p>
  </section>;
}
