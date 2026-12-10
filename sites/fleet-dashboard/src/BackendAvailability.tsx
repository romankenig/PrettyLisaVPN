import Infrastructure from "./Infrastructure";
import { observationState } from "./topology";
import { useCallback, useEffect, useRef, useState } from "react";
import { Clock3, LockKeyhole, RefreshCw } from "lucide-react";
import ReportNavigation from "./ReportNavigation";
import { date, TIME_ZONE_LABEL } from "./time";
import { backendDayMarkers, backendHistory, httpAvailability, observationIsFresh, parseBackendAvailability, sumHttpCounts,
  type BackendAvailability as Snapshot, type BackendNode, type BackendSource, type BackendService, type BackendEvent, type HttpCounts } from "./backendStatus";

const number = (value: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value);
const percent = (value: HttpCounts) => { const result = httpAvailability(value); return result === null ? "—" : `${number(result)}%`; };
const roles = { ACTIVE: "API запущен", STANDBY: "API в ожидании", UNAVAILABLE: "Недоступен", UNKNOWN: "Нет подтверждения" };
const availabilityNames = { HEALTHY: "Успешные ответы", DEGRADED: "Есть ошибки", FAILED: "Нет успешных ответов", UNKNOWN: "Нет наблюдений", STANDBY: "Ожидание API" };
const eventNames: Record<BackendEvent["kind"], string> = { FAILOVER: "Переключение на резерв", RECOVERED: "Узел восстановлен", BACKUP_FAILED: "Ошибка резервной копии", BACKUP_OK: "Резервная копия создана", NODE_UNAVAILABLE: "Узел недоступен", REPLICATION_LAG: "Отставание репликации", QUORUM_LOST: "Потерян кворум" };

function Counts({ value }: { value: HttpCounts }) {
  const total = value.ok + value.failed + value.rejected + value.standby;
  return <div className="ha-counts"><span>Без ошибок: <b>{number(value.ok)}</b></span><span>Неуспешные запросы: <b>{number(value.failed)}</b></span><span>Ожидание API: <b>{number(value.standby)}</b></span><span>Отклонено 4xx: <b>{number(value.rejected)}</b></span><span>Средняя задержка: <b>{total ? `${number(value.latency_sum_ms / total)} мс` : "—"}</b></span><span>Максимум: <b>{total ? `${number(value.latency_max_ms)} мс` : "—"}</b></span></div>;
}

function NodeHistory({ node, snapshot, source, service, now, unavailable }: { node: BackendNode; snapshot: Snapshot; source: BackendSource; service: BackendService; now: number; unavailable: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const history = backendHistory(node, snapshot.generated_at, source, service, now);
  const focused = history.find(hour => hour.at === selected), summary = sumHttpCounts(history.map(hour => hour.value));
  const fresh = !unavailable && observationIsFresh(snapshot.generated_at, now) && observationIsFresh(node.observed_at, now);
  const waiting = fresh && node.state === "STANDBY" && service === "api";
  const covered = history.filter(hour => hour.state !== "UNKNOWN").length;
  return <section className="panel history-panel ha-node" aria-label={`${node.name}: почасовая доступность`}>
    <div className="section-title"><div><div className="eyebrow">{snapshot.deployment_phase === "rehearsal" ? "Тестовый HA-контур · " : ""}Наблюдаемый узел</div><h2>{node.name}</h2><p>Backend: {node.backend_version ?? "недоступна"} · Отставание реплики: {node.replication_lag_bytes === null ? "нет данных" : `${number(node.replication_lag_bytes)} байт`}</p></div><span className={`badge ${fresh && node.state === "ACTIVE" && node.ready ? "good" : "neutral"}`}>{fresh ? roles[node.state] : "Состояние не подтверждено"}</span></div>
    <div className="ha-summary"><strong>{waiting ? "В ожидании" : percent(summary)} <small>{waiting ? "API сейчас выключен" : "успешных запросов за период"}</small></strong><span>{covered} / 168 часов с наблюдениями</span><span>Ответ API /ready: {fresh && node.ready !== null ? node.ready ? "успешный" : "не получен" : "не подтверждён"}</span></div>
    {waiting && <p className="ha-current-state">Репликация PostgreSQL и Valkey: {node.replica_healthy === true ? "работает" : node.replica_healthy === false ? "есть проблема" : "нет подтверждения"}. Успешных HTTP-запросов за период: {percent(summary)}. Ожидание не считается успешным ответом.</p>}
    <Counts value={summary} />
    <div className="ha-timeline-scroll"><div className="ha-timeline-inner"><div className="days ha-days">{backendDayMarkers(history).map(marker => <span key={marker.at} style={{ left: `${100 * marker.index / 168}%` }}>{date(marker.at, false)}</span>)}</div>
      <div className="timeline" aria-label={`История ${service === "api" ? "API" : "сайта"} за 7 дней`}>{history.map(hour => <button type="button" key={hour.at} className={`hour ${hour.state}`} aria-pressed={selected === hour.at} onClick={() => setSelected(hour.at)} title={`${date(hour.at)} ${TIME_ZONE_LABEL}: ${availabilityNames[hour.state]}, ${percent(hour.value)}${hour.current ? " · час продолжается" : ""}`} aria-label={`${date(hour.at)} ${TIME_ZONE_LABEL}: ${availabilityNames[hour.state]}${hour.current ? ", час продолжается" : ""}`} />)}</div></div></div>
    <div className="legend">{(["HEALTHY", "DEGRADED", "FAILED", "STANDBY", "UNKNOWN"] as const).map(state => <span key={state}><i className={state} />{availabilityNames[state]}</span>)}</div>
    {focused && <div className="ha-hour-detail" role="region" aria-label="Выбранный час"><h3>{date(focused.at)}–{date(new Date(Date.parse(focused.at) + 3600000).toISOString())} {TIME_ZONE_LABEL}</h3><p>{percent(focused.value)} · {availabilityNames[focused.state]}{focused.current ? " · текущий час ещё не завершён" : ""}</p><Counts value={focused.value} /></div>}
    <p className="analytics-footnote">Отсутствие запросов не подтверждает доступность. Штатное ожидание API выделяется только при свежем подтверждении репликации. {source === "probes" && snapshot.role_accounting_since && `Отдельный учёт ожидания начат ${date(snapshot.role_accounting_since)} ${TIME_ZONE_LABEL}; прежние ошибки сохранены без пересчёта.`}</p>
  </section>;
}

export default function BackendAvailability() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null), [error, setError] = useState(false), [busy, setBusy] = useState(false);
  const [source, setSource] = useState<BackendSource>("requests"), [service, setService] = useState<BackendService>("api"), [now, setNow] = useState(Date.now());
  const inFlight = useRef(false), controller = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    const request = new AbortController(); controller.current = request;
    const timeout = setTimeout(() => request.abort(), 8000);
    try {
      const response = await fetch("/dashboard/api/backend-availability", { cache: "no-store", signal: request.signal });
      if (!response.ok) throw new Error("unavailable");
      setSnapshot(parseBackendAvailability(await response.json())); setError(false);
    } catch { setError(true); } finally { clearTimeout(timeout); inFlight.current = false; setBusy(false); }
  }, []);
  useEffect(() => {
    document.title = "PrettyLisaVPN — Доступность backend";
    void refresh(); const polling = setInterval(() => void refresh(), 30000), clock = setInterval(() => setNow(Date.now()), 10000);
    return () => { clearInterval(polling); clearInterval(clock); controller.current?.abort(); };
  }, [refresh]);
  const stale = snapshot !== null && !observationIsFresh(snapshot.generated_at, now);
  const active = snapshot?.nodes.filter(node => node.state === "ACTIVE" && observationIsFresh(node.observed_at, now)) ?? [];
  const current = !!snapshot && !stale && !error;
  const standby = snapshot?.nodes.find(node => node.state === "STANDBY" && observationIsFresh(node.observed_at, now));
  const majorities = snapshot?.topology?.nodes.flatMap(node => node.observations.filter(o => o.key === "etcd_majority" && observationState(o, now, !current) !== "UNKNOWN")) ?? [];
  const quorum = majorities.length ? majorities.some(o => o.state === "FAILED") ? "Не подтверждено" : majorities.some(o => o.state === "DEGRADED") ? "Есть, без запаса" : "Подтверждено" : "Нет свежих данных";
  const failover = snapshot?.events.filter(event => event.kind === "FAILOVER").sort((a,b) => b.at.localeCompare(a.at))[0];
  return <>
    <header className="topbar"><a href="/dashboard/"><img src="/dashboard/logo.svg" alt="PrettyLisaVPN" width={236} height={54} /></a><div className="private"><LockKeyhole size={14} />Приватный мониторинг</div></header>
    <main className="workspace ha-page"><ReportNavigation current="backend" />
      <div className="heading"><div><div className="eyebrow">Backend / основной и резервный серверы</div><h1>Доступность backend</h1><p>HTTPS-запросы сайта и приложений · последние 7 дней · время {TIME_ZONE_LABEL}</p></div><button type="button" className="refresh" aria-label="Обновить состояние backend" disabled={busy} onClick={() => void refresh()}><RefreshCw size={18} className={busy ? "spin" : ""} /></button></div>
      {(error || stale) && <div className="notice" role="alert">{error ? "Не удалось получить свежие данные мониторинга." : "Данные мониторинга устарели."} {snapshot ? "История ниже сохранена; текущее состояние не подтверждено." : "Доступность серверов пока не подтверждена."}</div>}
      {snapshot?.deployment_phase === "rehearsal" && <div className="notice" role="status">Это тестовый HA-контур с тестовыми данными. Статистика действующего production-сервера сюда не входит. Остановка действующего основного сервера пока не переключает пользователей на эти узлы. История включает период настройки; испытание полного отказа ещё не подтверждено.</div>}
      {snapshot?.deployment_phase === "unknown" && <div className="notice" role="status">Контур наблюдений не подтверждён. Эти данные нельзя считать подтверждением работы production.</div>}
      {current && active.length > 1 && <div className="notice" role="alert">Одновременно отмечены два активных сервера. Требуется проверка единственного узла записи.</div>}
      <section className="metrics ha-metrics" aria-label="Состояние резервирования">
        <article className="metric"><span>{snapshot?.deployment_phase === "rehearsal" ? "Активный API тестового контура" : "Активный API"}</span><strong className="time">{current && active.length === 1 ? active[0].name : "Не подтверждено"}</strong><p>Роль узла; количество запросов показано ниже</p></article>
        <article className="metric"><span>Автопереключение</span><strong className="time">{current && snapshot.auto_failover !== null ? snapshot.auto_failover ? "Включено" : "Выключено" : "Нет данных"}</strong><p>Состояние механизма переключения</p></article>
        <article className="metric"><span>Последняя успешная копия</span><strong className="time">{date(snapshot?.backup.last_success_at ?? null)}</strong><p>{current ? snapshot.backup.state === "FAILED" ? "Последняя попытка завершилась ошибкой" : snapshot.backup.state === "OK" ? "Создание подтверждено; восстановление проверяется отдельно" : "Состояние не подтверждено" : "Состояние не подтверждено"}</p></article>
        <article className="metric"><span>Данные мониторинга</span><strong className="time">{date(snapshot?.generated_at ?? null)}</strong><p>Обновление каждые 30 секунд · {TIME_ZONE_LABEL}</p></article>
      </section>
      <section className="metrics ha-metrics" aria-label="Готовность и проверка инфраструктуры">
        <article className="metric"><span>Готовность реплики</span><strong className="time">{current && standby ? standby.replica_healthy === true ? "Репликация работает" : standby.replica_healthy === false ? "Есть проблема" : "Нет данных" : "Нет свежих данных"}</strong><p>Не заменяет испытание принятия основной роли</p></article>
        <article className="metric"><span>Большинство etcd</span><strong className="time">{quorum}</strong><p>По свежим проверкам узлов; отказ C не равен отказу API</p></article>
        <article className="metric"><span>Последнее переключение</span><strong className="time">{date(failover?.at ?? null)}</strong><p>Наблюдаемое событие, а не подтверждение нового отказного испытания</p></article>
        <article className="metric"><span>Приёмка продукта и restore</span><strong className="time">Нет данных</strong><p>HTTP 200 и успешная копия не подтверждают вход, VPN, оплату и восстановление</p></article>
      </section>
      {snapshot && <Infrastructure topology={snapshot.topology ?? null} nodes={snapshot.nodes} now={now} unavailable={!current} />}
      <div className="ha-filters"><label>Источник<select value={source} onChange={event => setSource(event.target.value as BackendSource)}><option value="probes">Проверочные HTTP-запросы</option><option value="requests">Запросы сайта и приложений</option></select></label><label>Сервис<select value={service} onChange={event => setService(event.target.value as BackendService)}><option value="api">API приложений</option><option value="website">Сайт</option></select></label></div>
      <p className="ha-explanation">{source === "probes" ? "Отдельные проверки HTTP-ответа и ожидаемого содержимого. Пинг сервера не считается проверкой приложения." : "Фактические запросы, обработанные каждым узлом. Отказы 4xx показаны отдельно и не включены в процент успешных ответов."} Процент относится к наблюдавшимся запросам, а не ко всему времени работы.</p>
      <details className="ha-filter-help"><summary>Как читать фильтры и показатели</summary><p><b>Проверочные HTTP-запросы</b> — регулярные запросы независимого наблюдателя. Для API проверяется /ready и доступ к PostgreSQL/Valkey; для сайта — HTTP 200 и содержимое страницы. Это не полная проверка входа, оплаты или VPN.</p><p><b>Запросы сайта и приложений</b> — фактические запросы, дошедшие до узла. Недошедший запрос не появится в его журнале, поэтому этот источник нужно читать вместе с проверочными запросами.</p><p><b>API приложений</b> и <b>Сайт</b> показываются отдельно: работа сайта не доказывает работу API или VPN. Процент — доля успешных запросов, а не процент времени. Ответы 4xx и подтверждённое ожидание API исключаются из расчёта.</p></details>
      {snapshot ? snapshot.nodes.map(node => <NodeHistory key={node.id} node={node} snapshot={snapshot} source={source} service={service} now={now} unavailable={error} />) : <div className="panel empty"><Clock3 size={25} /><h2>{busy ? "Получаем наблюдения…" : "Наблюдений пока нет"}</h2><p>После подключения мониторинга здесь появится почасовая история обоих серверов.</p></div>}
      <section className="panel ha-events"><div className="section-title"><h2>Отказы, переключения и резервные копии</h2></div>{snapshot?.events.length ? <ol>{[...snapshot.events].sort((a, b) => b.at.localeCompare(a.at)).map((event, index) => <li key={`${event.at}-${index}`}><time dateTime={event.at}>{date(event.at)} {TIME_ZONE_LABEL}</time><span>{eventNames[event.kind]}{event.node_id && ` · ${snapshot.nodes.find(node => node.id === event.node_id)?.name}`}</span></li>)}</ol> : <p className="ha-explanation">{snapshot ? "В полученной истории событий нет." : "История событий недоступна."}</p>}</section>
      <footer><span><LockKeyhole size={13} />Только агрегированные технические показатели. История посещений не собирается.</span></footer>
    </main>
  </>;
}
