import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import ReportNavigation from "./ReportNavigation";
import { parseBackendAvailability, type BackendAvailability as Snapshot } from "./backendStatus";
import { clip, duration, percent, readHistory, stamp, stateNames, streams, summary, type History, type Interval, type Stream } from "./reliability";

const names: Record<Stream,string> = { service:"Публичный API", timeweb:"Timeweb · сервер A", netcup:"Netcup · сервер B", protection:"Защита резервом" };
const color = {UP:"#188369",ACTIVE:"#188369",STANDBY:"#9270cf",DOWN:"#d44848",DEGRADED:"#cc8a19",UNKNOWN:"#c8ccd5"};
function Curve({ title, points, lines, unit }: { title:string; points:History["hours"]; lines:{name:string;color:string;value:(p:History["hours"][number])=>number|null}[]; unit:string }) {
  const [selected,setSelected] = useState<number|null>(null);
  const max = Math.max(1,...points.flatMap(p=>lines.map(l=>l.value(p) ?? 0)));
  const x = (i:number) => 50+900*i/Math.max(1,points.length-1);
  const y = (v:number) => 155-125*v/max;
  const index = selected === null ? null : Math.min(selected,points.length-1);
  return <section className="panel reliability-chart"><h3>{title}</h3><div className="analytics-legend">{lines.map(l=><span key={l.name} style={{color:l.color}}>{l.name}</span>)}</div>{points.length ? <>
    <svg viewBox="0 0 1000 190" role="img" aria-label={title}>
      {[0,.5,1].map(f=><g key={f}><path d={`M50 ${y(max*f)}H950`} stroke="#ddd"/><text x="45" y={y(max*f)+4} textAnchor="end">{(max*f).toLocaleString("ru-RU",{maximumFractionDigits:1})}</text></g>)}
      {lines.map(l=><g key={l.name}>{points.map((p,i)=>{const v=l.value(p), prior=i>0?l.value(points[i-1]):null;return v===null?null:<g key={p.at}>{prior!==null && i>0 && p.at-points[i-1].at===3600 && <path d={`M${x(i-1)} ${y(prior)}L${x(i)} ${y(v)}`} stroke={l.color} fill="none"/>}<circle cx={x(i)} cy={y(v)} r="3" fill={l.color}/></g>;})}</g>)}
      <text x="50" y="182">{stamp(points[0].at)}</text><text x="950" y="182" textAnchor="end">{stamp(points.at(-1)!.at)}</text>
    </svg><label>Час наблюдения<input type="range" min="0" max={points.length-1} value={index ?? points.length-1} onChange={e=>setSelected(Number(e.target.value))}/></label>
    <p>{stamp(points[index ?? points.length-1].at)} · {lines.map(l=>`${l.name}: ${l.value(points[index ?? points.length-1])?.toLocaleString("ru-RU") ?? "—"} ${unit}`).join(" · ")}</p>
  </> : <p>Наблюдений за выбранный период нет.</p>}</section>;
}
function utcInput(seconds:number) { return new Date((seconds+10800)*1000).toISOString().slice(0,16); }
export default function BackendAvailability() {
  const [data,setData] = useState<History|null>(null), [legacy,setLegacy] = useState<Snapshot|null>(null), [error,setError] = useState(false), [busy,setBusy] = useState(false);
  const [now,setNow] = useState(Date.now()/1000), [period,setPeriod] = useState("7"), [from,setFrom] = useState(utcInput(Date.now()/1000-86400)), [to,setTo] = useState(utcInput(Date.now()/1000));
  const [selected,setSelected] = useState<{stream:Stream;row:Interval}|null>(null), [revision,setRevision] = useState(0);
  useEffect(()=>{
    document.title="PrettyLisaVPN — История доступности";
    let controller=new AbortController();let pending=false;let disposed=false;
    const refresh=async()=>{if(pending||disposed)return;pending=true;controller=new AbortController();setBusy(true);const timeout=setTimeout(()=>controller.abort(),15000);try{
      const response=await fetch("/dashboard/api/backend-availability",{cache:"no-store",signal:controller.signal});if(!response.ok)throw Error();
      const raw=await response.json();const snapshot=parseBackendAvailability(raw);setLegacy(snapshot);
      setData(raw.reliability?readHistory(raw.reliability):null);setError(false);
    }catch{if(!disposed)setError(true);}finally{clearTimeout(timeout);pending=false;setBusy(false);}};
    void refresh();const polling=setInterval(()=>void refresh(),30000), clock=setInterval(()=>setNow(Date.now()/1000),10000);
    return()=>{disposed=true;controller.abort();clearInterval(polling);clearInterval(clock);};
  },[revision]);
  const end=period==="custom"?Math.min(now,Date.parse(to+"+03:00")/1000):now;
  const start=period==="custom"?Date.parse(from+"+03:00")/1000:end-Number(period)*86400;
  const valid=Number.isFinite(start)&&Number.isFinite(end)&&start<end&&end-start<=90*86400&&start>=now-90*86400-60;
  const stale=!!data&&now-data.generated_at>60;
  const rows=useMemo(()=>Object.fromEntries(streams.map(s=>[s,valid?clip(data?.intervals[s]??[],start,end):[]])) as Record<Stream,Interval[]>,[data,start,end,valid]);
  const totals=summary(rows.service,start,end), switches=data?.events.filter(e=>e.kind==="ROLE_CHANGE"&&e.at>=start&&e.at<=end)??[];
  const incidents=streams.flatMap(stream=>rows[stream].filter(r=>r[2]==="DOWN"||r[2]==="DEGRADED").map(row=>({stream,row}))).sort((a,b)=>b.row[0]-a.row[0]);
  const hours=data?.hours.filter(h=>h.at+3600>start&&h.at<end)??[];
  function zoom(row:Interval) {setFrom(utcInput(Math.max(now-90*86400,row[0]-300)));setTo(utcInput(Math.min(now,row[1]+300)));setPeriod("custom");}
  return <><header className="topbar"><a href="/dashboard/"><img src="/dashboard/logo.svg" alt="PrettyLisaVPN" width="236" height="54"/></a><span>Приватный мониторинг</span></header>
  <main className="workspace reliability-page"><ReportNavigation current="backend"/>
    <div className="heading"><div><h1>История доступности</h1><p>Публичный API, серверы и резерв · GMT+3</p></div><button className="refresh" disabled={busy} onClick={()=>setRevision(v=>v+1)} aria-label="Обновить отчёт"><RefreshCw size={18}/></button></div>
    <div className="reliability-controls"><label>Период<select value={period} onChange={e=>{setPeriod(e.target.value);setSelected(null);}}><option value="1">24 часа</option><option value="7">7 дней</option><option value="30">30 дней</option><option value="90">90 дней</option><option value="custom">Выбрать период</option></select></label>{period==="custom"&&<><label>С · GMT+3<input type="datetime-local" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>По · GMT+3<input type="datetime-local" value={to} onChange={e=>setTo(e.target.value)}/></label></>}</div>
    {!valid&&<div className="notice" role="alert">Выберите интервал внутри последних 90 дней; начало должно быть раньше окончания.</div>}
    {(error||stale)&&<div className="notice" role="alert">Свежие данные недоступны. Сохранённая история показана до последнего наблюдения; дальнейшее время — «нет наблюдений».</div>}
    {!data&&<div className="notice">{busy?"Получаем историю…":"Подробная история ещё не поступила. Старые почасовые данные доступны в архиве ниже; они не пересчитываются в минуты доступности."}</div>}
    {legacy?.deployment_phase!=="production"&&<div className="notice">Контур production не подтверждён: эти данные не подтверждают его доступность.</div>}
    {valid&&<><section className="metrics" aria-label="Итоги за период">
      <article className="metric"><span>Доступность сервиса</span><strong>{percent(totals.percent)}</strong><p>Покрытие наблюдениями: {percent(totals.coverage)}</p></article>
      <article className="metric"><span>Простой сервиса</span><strong>{duration(totals.totals.DOWN)}</strong><p>Нет наблюдений: {duration(totals.totals.UNKNOWN)}</p></article>
      <article className="metric"><span>Интервалы отказа API</span><strong>{totals.incidents}</strong><p>Самый долгий в периоде: {duration(totals.longest)}</p></article>
      <article className="metric"><span>Смена активного узла</span><strong>{switches.length}</strong><p>По наблюдаемым ролям серверов</p></article>
    </section>
    <section className="panel reliability-timeline"><h2>Как работала система</h2><p>{stamp(start)} — {stamp(end)} · выберите участок для подробностей</p>
      <div className="reliability-legend">{Object.entries(stateNames).map(([s,label])=><span key={s}><i style={{background:color[s as keyof typeof color]}}/>{label}</span>)}</div>
      {streams.map(stream=><div className="reliability-track" key={stream}><b>{names[stream]}</b><div className="reliability-bar">{rows[stream].map((r,i)=><button type="button" key={i} style={{left:`${100*(r[0]-start)/(end-start)}%`,width:`${100*(r[1]-r[0])/(end-start)}%`,background:color[r[2]],zIndex:r[2]==="DOWN"||r[2]==="DEGRADED"?1:0}} title={`${names[stream]}: ${stateNames[r[2]]} · ${stamp(r[0])} — ${stamp(r[1])} · ${duration(r[1]-r[0])}`} aria-label={`${names[stream]}: ${stateNames[r[2]]}, ${duration(r[1]-r[0])}`} onClick={()=>setSelected({stream,row:r})}/>)}</div></div>)}
      <div className="reliability-axis"><span>{stamp(start)}</span><span>{stamp((start+end)/2)}</span><span>{stamp(end)}</span></div>
      {selected&&<div className="reliability-detail"><h3>{names[selected.stream]} · {stateNames[selected.row[2]]}</h3><p>{stamp(selected.row[0])} — {stamp(selected.row[1])} · {duration(selected.row[1]-selected.row[0])}</p><button onClick={()=>zoom(selected.row)}>Увеличить участок</button><p>Наблюдаемые события в этом интервале:</p>{data?.events.filter(e=>e.at>=selected.row[0]&&e.at<=selected.row[1]).map((e,i)=><p key={i}>{stamp(e.at)} · {e.kind==="ROLE_CHANGE"?`${e.source} → ${e.target}`:`Изменилась версия ${e.source}: ${e.target}`}</p>)}<h4>Последовательность состояний</h4>{streams.filter(s=>s!=="protection").flatMap(s=>rows[s].filter(r=>r[0]>=selected.row[0]-60&&r[0]<=selected.row[1]+60).map(r=>({s,r}))).sort((a,b)=>a.r[0]-b.r[0]).map(({s,r},i)=><p key={i}>{stamp(r[0])} · {names[s]}: {stateNames[r[2]]}</p>)}<p>Причина и ручной/автоматический режим не устанавливаются по одной смене роли. Время определяется проверками, с точностью около 15 секунд.</p></div>}
    </section>
    <section className="panel"><h2>Работа каждого сервера</h2><div className="reliability-table"><table><thead><tr><th>Сервер</th><th>Исправен</th><th>Активен</th><th>Готовый резерв</th><th>Недоступен</th><th>Проблема резерва</th><th>Нет данных</th></tr></thead><tbody>{(["timeweb","netcup"] as const).map(s=>{const t=summary(rows[s],start,end);return <tr key={s}><th>{names[s]}</th><td>{percent(t.percent)}<small>Покрытие {percent(t.coverage)}</small></td><td>{duration(t.totals.ACTIVE)}</td><td>{duration(t.totals.STANDBY)}</td><td>{duration(t.totals.DOWN)}</td><td>{duration(t.totals.DEGRADED)}</td><td>{duration(t.totals.UNKNOWN)}</td></tr>;})}</tbody></table></div><p>Без подтверждённого исправного резерва: {duration(summary(rows.protection,start,end).totals.DOWN)}. Неизвестное состояние резерва: {duration(summary(rows.protection,start,end).totals.UNKNOWN)}.</p></section>
    <section className="panel"><h2>Сбои и переключения</h2><div className="reliability-table"><table><thead><tr><th>Начало — окончание</th><th>Что наблюдалось</th><th>Длительность в периоде</th><th>Влияние на публичный API</th><th/></tr></thead><tbody>{incidents.slice(0,200).map(({stream,row},i)=>{const effect=summary(rows.service,row[0],row[1]);return <tr key={i}><td>{stamp(row[0])}<small>{stamp(row[1])}{row[1]>=Math.min(end,data?.generated_at??end)?" · последнее наблюдение":""}</small></td><td>{names[stream]} · {stateNames[row[2]]}</td><td>{duration(row[1]-row[0])}</td><td>{effect.totals.DOWN?`Простой ${duration(effect.totals.DOWN)}`:effect.totals.UNKNOWN?"Есть пробелы наблюдения":"Без наблюдаемого простоя"}</td><td><button onClick={()=>{setSelected({stream,row});zoom(row);}}>Разобрать</button></td></tr>;})}</tbody></table></div>{!incidents.length&&<p>За наблюдаемую часть периода отказов не зафиксировано.</p>}{incidents.length>200&&<p>Показаны 200 последних интервалов из {incidents.length}. Сузьте период для подробностей.</p>}
      <h3>Смена ролей и версий</h3>{data?.events.filter(e=>e.at>=start&&e.at<=end).slice(-200).reverse().map((e,i)=><p key={i}><b>{stamp(e.at)}</b> · {e.kind==="ROLE_CHANGE"?`${e.source} → ${e.target}`:`${e.source}: версия ${e.target}`}</p>)}{!data?.events.some(e=>e.at>=start&&e.at<=end)&&<p>Событий за период нет.</p>}
    </section>
    <details className="panel reliability-diagnostics"><summary>Технические подробности: задержки, ошибки и репликация</summary><p>Почасовые значения; крайние часы могут выходить за выбранные минуты. Задержки — успешные внешние проверки API, p50/p95 — верхняя граница корзины гистограммы. Это не задержки всех пользовательских запросов.</p>
      <Curve title="Время ответа публичного API" points={hours} unit="мс" lines={[{name:"Медиана",color:"#188369",value:p=>p.p50},{name:"p95",color:"#7136ca",value:p=>p.p95}]}/>
      <Curve title="Ошибки внешних проверок" points={hours} unit="проверок" lines={[{name:"Всего неуспешных",color:"#d44848",value:p=>p.failed},{name:"5xx",color:"#cc8a19",value:p=>p.http5xx},{name:"4xx",color:"#7136ca",value:p=>p.http4xx},{name:"Транспорт / таймаут",color:"#2462ab",value:p=>p.transport}]}/>
      <Curve title="Максимальное отставание реплики за час" points={hours} unit="байт" lines={[{name:"Timeweb",color:"#188369",value:p=>p.lag.timeweb},{name:"Netcup",color:"#7136ca",value:p=>p.lag.netcup}]}/>
    </details></>}
    <details className="panel"><summary>Дневные итоги за год</summary><p>Завершённые интервалы публичного API, по дням GMT+3. Сегодня и дни начала сбора неполные; пропущенное время не считается успешным.</p><div className="reliability-table"><table><thead><tr><th>День</th><th>Работал</th><th>Простой</th><th>Покрытие суток</th></tr></thead><tbody>{[...new Set(data?.days.filter(d=>d.stream==="service").map(d=>d.at)??[])].reverse().map(at=>{const day=data!.days.filter(d=>d.stream==="service"&&d.at===at);const up=day.find(d=>d.state==="UP")?.seconds??0,down=day.find(d=>d.state==="DOWN")?.seconds??0;return <tr key={at}><td>{new Date(at*1000).toLocaleDateString("ru-RU",{timeZone:"Europe/Moscow"})}</td><td>{duration(up)}</td><td>{duration(down)}</td><td>{percent((up+down)/86400*100)}</td></tr>;})}</tbody></table></div></details>
    <details className="panel"><summary>Архив прежних почасовых наблюдений · последние 7 дней</summary><p>Доля ответов не переводится в минуты простоя. Историческая точность — один час.</p><div className="reliability-table"><table><thead><tr><th>Час</th><th>Сервер</th><th>Успешные проверки</th><th>Неуспешные</th><th>Ожидание</th></tr></thead><tbody>{legacy?.nodes.flatMap(n=>n.hours.map(h=>({n,h}))).sort((a,b)=>b.h.at.localeCompare(a.h.at)).map(({n,h})=><tr key={n.id+h.at}><td>{stamp(Date.parse(h.at)/1000)}</td><td>{n.name}</td><td>{h.probes.api.ok}</td><td>{h.probes.api.failed}</td><td>{h.probes.api.standby}</td></tr>)}</tbody></table></div></details>
    <details className="panel"><summary>Как считаются показатели</summary><p>Доступность — доля исправного времени среди наблюдаемого. Публичный API проверяется через обычный DNS и HTTPS, включая готовность PostgreSQL и Valkey. Это не проверка VPN-трафика, оплаты или входа.</p><p>Исправность узла учитывает его роль: активный API или готовый резерв с репликацией. Недоступность по сети отражает точку зрения наблюдателя и не доказывает выключение машины. Состояние удерживается не дольше 30 секунд; дальнейший пробел неизвестен. Продолжение текущего состояния после последнего опубликованного наблюдения не дорисовывается.</p><p>Начало подробного сбора: {data?stamp(data.since):"ожидается"}. Детализация хранится 90 дней, дневные итоги — год. Плановые работы входят в доступность; смена версии отмечается отдельно. При увеличении участка метрики пересчитываются только за него.</p></details>
  </main></>;
}
