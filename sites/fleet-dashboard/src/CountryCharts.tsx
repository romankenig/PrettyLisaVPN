import "./countries.css";
import { useState } from "react";
import { formatDay } from "./analytics";
import { countrySeries, type CountryHistory, type Measure } from "./countries";

const names = new Intl.DisplayNames(["ru"], { type: "region" });
const special: Record<string,string> = { OTHER:"Другие страны", ZZ:"Неизвестно", LEGACY:"До начала сбора" };
const palette = ["#5f22d9","#16867c","#d7ad0d","#ac73ff","#2c016d","#51d6ca"];
const colors: Record<string,string> = { OTHER:"#75718c", ZZ:"#ad7954", LEGACY:"#d9d9e2" };
const label = (code:string) => special[code] ?? names.of(code) ?? code;

function CountryChart({ history, measure }: { history: CountryHistory; measure: Measure }) {
  const [shares,setShares] = useState(false);
  const [selected,setSelected] = useState("");
  const [focus,setFocus] = useState<string>();
  const { points } = history;
  const { countries, series, totals } = countrySeries(points.map(p => p[measure]), selected);
  const active = points.findIndex(p => p.date === focus);
  const i = active < 0 ? points.length-1 : active;
  const max = shares ? 100 : Math.max(1,...totals);
  const title = measure === "connections" ? "Откуда подключаются" : "Откуда регистрируются";
  const color = (code:string,k:number) => colors[code] ?? palette[k];
  return <section className="panel analytics-chart country-chart">
    <div className="section-title"><h2>{title}</h2>
      <div className="device-chart-controls">
        <select aria-label={title + " · страна"} value={countries.includes(selected) ? selected : ""} onChange={e=>setSelected(e.target.value)}>
          <option value="">Все страны</option>
          {countries.map(c=><option key={c} value={c}>{label(c)}</option>)}
        </select>
        <div className="chart-switch" role="group" aria-label={title + " · единицы"}>
          <button aria-pressed={!shares} onClick={()=>setShares(false)}>Количество</button>
          <button aria-pressed={shares} onClick={()=>setShares(true)}>Доли, %</button>
        </div>
      </div>
    </div>
    <p className="metric-definition">{measure === "connections"
      ? "Каждая подтверждённая сессия учитывается по дню подтверждения. Страна определяется при запросе подключения, до запуска туннеля."
      : "Каждый новый аккаунт учитывается один раз по дню создания. Повторные входы и гостевые подключения исключены."}</p>
    {series.length ? <>
      <div className="analytics-legend">{series.map(({code},k)=><span key={code}><i style={{background:color(code,k)}}/>{label(code)}</span>)}</div>
      <div className="country-scale"><span>{max.toLocaleString("ru-RU")}{shares && "%"}</span><span>0</span></div>
      <div className="country-bars">{points.map((point,j)=>{
        const total = totals[j];
        return <button key={point.date} aria-label={formatDay(point.date)+" · "+total} aria-pressed={j===i}
          onClick={()=>setFocus(point.date)} onFocus={()=>setFocus(point.date)} onPointerEnter={()=>setFocus(point.date)}>
          {series.map(({code,values},k)=><span key={code} style={{background:color(code,k),height:100*values[j]/(shares ? total || 1 : max)+"%"}}/>)}
        </button>;
      })}</div>
      <div className="country-axis">{[...new Set([0,Math.floor(points.length/2),points.length-1])].map(j=><span key={j}>{formatDay(points[j].date)}</span>)}</div>
      <div className="country-reading" aria-live="polite">
        <b>{formatDay(points[i].date)}{i===points.length-1 && " · неполный день"} · всего {totals[i]}</b>
        {series.map(({code,values},k)=><span key={code}><i style={{background:color(code,k)}}/>{label(code)} {values[i]} {totals[i]>0 && "("+ (100*values[i]/totals[i]).toLocaleString("ru-RU",{maximumFractionDigits:2})+"%)"}</span>)}
      </div>
    </> : <p>За выбранный период и тарифы событий нет.</p>}
    <p className="metric-definition">Дни по Москве. Доля от всех событий дня, включая записи без страны. Выберите страну, чтобы выделить её среди остальных. «Неизвестно» означает, что страну определить не удалось. До начала сбора страна не сохранялась.</p>
  </section>;
}

export default function CountryCharts({history}:{history?:CountryHistory}) {
  if (!history) return <p>Распределение по странам пока недоступно.</p>;
  return <>
    <CountryChart history={history} measure="connections"/>
    <CountryChart history={history} measure="registrations"/>
    <p className="analytics-footnote">Страна по внешнему IP может отражать другой VPN или прокси. <a href="https://db-ip.com/" rel="noreferrer" target="_blank">IP Geolocation by DB-IP</a> · Country Lite, декабрь 2026 · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Диапазоны преобразованы для локального поиска.</p>
  </>;
}
