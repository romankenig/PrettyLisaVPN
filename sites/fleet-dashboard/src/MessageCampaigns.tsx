import { useEffect, useState } from "react";
import CampaignTimeline from "./CampaignTimeline";
import ReportNavigation from "./ReportNavigation";
import { campaignPeriod, acknowledgementRate, campaignPlatforms, campaignRequest, modeLabels, newPublication, statusLabels, type Campaign, type CampaignSummary, type Content, type Mode, type Publication } from "./campaigns";

const metricHints = {
  audience: "Число уникальных активных зарегистрированных аккаунтов, подходящих под фильтры рассылки при запуске: выбранные пользователи, тариф, платформа и последняя известная версия хотя бы одного активного устройства. DEMO и устройства без известной версии исключены. Значение фиксируется один раз; это не число доставок. Для отложенной рассылки фиксация выполняется первым проходом фоновой задачи после начала (обычно в течение минуты), либо перед первой выдачей. Позднее состав получателей может измениться, и показы могут превысить этот ориентир. У старых рассылок исторического снимка нет. Ноль означает пустую аудиторию, «Нет данных» — отсутствие снимка.",
  delivered: "Число уникальных аккаунтов, которым сервер выдал сообщение приложению. Приложение могло закрыться до отображения: фактический показ на экране отдельно не отслеживается. Повторные запросы и устройства аккаунта не увеличивают счётчик; тестовые отправки исключены.",
  acknowledged: "Число уникальных аккаунтов, нажавших целевую кнопку: ссылку или переход внутри приложения. Кнопка закрытия, крестик, Escape и Back не учитываются. Один аккаунт считается один раз, в том числе в повторяемых рассылках. Учитываются только события новых версий приложений, принятые сервером; старые закрытия не пересчитываются. Нажатие не доказывает прочтение или завершение действия на целевой странице.",
  rate: "Подтверждено ÷ Показы × 100%. Это доля аккаунтов с целевым нажатием среди аккаунтов, которым API выдал сообщение. Старые версии приложений не передают такие события, поэтому показатель может быть неполным. При нуле показов или отсутствии нового счётчика на сервере отображается «—».",
};
function MetricHint({ label, text }: { label: string; text: string }) {
  return <>{label}<details className="campaign-hint"><summary aria-label={`Что означает «${label}»`}>?</summary><p>{text}</p></details></>;
}
const date = (value: string | null) => value ? new Date(value).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" }) : "—";
const localInput = (value: string | null) => value ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";

export default function MessageCampaigns() {
  const [items, setItems] = useState<CampaignSummary[]>([]);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [shared, setShared] = useState(false);
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [name, setName] = useState("");
  const [locale, setLocale] = useState("ru");
  const [newLocale, setNewLocale] = useState("");
  const [userIdsText, setUserIdsText] = useState("");
  const [testUser, setTestUser] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshed, setRefreshed] = useState<string | null>(null);
  const dirty = Boolean(publication && (!selected || name !== selected.name || JSON.stringify(publication) !== JSON.stringify(selected.publication)));
  const locked = Boolean(selected?.published);

  async function refresh(page = offset) {
    const data = await campaignRequest<{ items: CampaignSummary[]; has_more: boolean; shared_control_plane: boolean }>(`?offset=${page}`);
    setItems(data.items); setMore(data.has_more); setShared(data.shared_control_plane === true); setRefreshed(new Date().toISOString());
  }
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const data = await campaignRequest<{ items: CampaignSummary[]; has_more: boolean; shared_control_plane: boolean }>(`?offset=${offset}`);
        if (active) { setItems(data.items); setMore(data.has_more); setShared(data.shared_control_plane === true); setRefreshed(new Date().toISOString()); }
      } catch (reason) { if (active) setError(String(reason instanceof Error ? reason.message : reason)); }
    };
    void poll(); const timer = window.setInterval(poll, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [offset]);
  useEffect(() => {
    if (!selected?.id) return;
    let active = true;
    const id = selected.id;
    const poll = async () => {
      try {
        const data = await campaignRequest<Campaign>(`/${id}`);
        if (active) setSelected(previous => previous?.id === id ? { ...previous, timeline: data.timeline } : previous);
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : String(reason)); }
    };
    const timer = window.setInterval(poll, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [selected?.id]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  async function open(id: string) {
    const item = await campaignRequest<Campaign>(`/${id}`);
    setSelected(item); setPublication(item.publication); setName(item.name); setLocale(item.publication.default_locale); setTestUser(""); setUserIdsText(item.publication.user_ids?.join(", ") ?? "");
  }
  function canLeave() { return !dirty || window.confirm("Несохранённые изменения будут потеряны. Продолжить?"); }
  function create(copy = false) {
    if (!canLeave()) return;
    const draft = copy && publication ? { ...structuredClone(publication), id: crypto.randomUUID(), starts_at: null, expires_at: null } : newPublication(crypto.randomUUID());
    setSelected(null); setPublication(draft); setName(copy ? `${name} — копия` : ""); setLocale(draft.default_locale); setError(""); setNotice(""); setTestUser(""); setUserIdsText(draft.user_ids?.join(", ") ?? "");
  }
  function change(values: Partial<Publication>) { if (publication) setPublication({ ...publication, ...values }); }
  function contentChange(values: Partial<Content>) { if (publication) change({ localizations: { ...publication.localizations, [locale]: { ...publication.localizations[locale], ...values } } }); }
  async function save() {
    if (!publication) return;
    if (selected) await campaignRequest(`/${selected.id}`, "PUT", { name, publication, version: selected.version });
    else await campaignRequest("", "POST", { name, publication });
    await open(publication.id); await refresh(); setNotice("Черновик сохранён.");
  }
  async function action(kind: "test" | "publish" | "withdraw") {
    if (!selected || dirty) return;
    if (kind === "publish" && !window.confirm(`Опубликовать «${name}»? ${shared ? "Общая база: сообщение доступно тестовым и production-клиентам. " : ""}${publication?.user_ids ? `Указано аккаунтов: ${publication.user_ids.length}.` : "Аудитория: все подходящие зарегистрированные аккаунты."} Проверьте выбранные тарифы, платформы и версии.`)) return;
    if (kind === "withdraw" && !window.confirm("Отозвать рассылку и её тестовые сообщения? Новые выдачи прекратятся; уже выданное сообщение может оставаться до обновления приложения.")) return;
    await campaignRequest(`/${selected.id}/${kind}`, "POST", { version: selected.version, ...(kind === "test" ? { user_id: testUser.trim() } : {}) });
    await open(selected.id); await refresh();
    setNotice(kind === "test" ? "Тест опубликован только указанному аккаунту на 24 часа. Откройте подходящую версию приложения. Повтор для этого черновика и аккаунта не создаёт дубликат." : kind === "publish" ? "Рассылка опубликована. Приложения получат её при следующем запросе сообщений." : "Рассылка и тестовые сообщения отозваны.");
  }
  const content = publication?.localizations[locale];
  return <><header className="topbar"><a href="/dashboard/"><img src="/dashboard/logo.svg" alt="PrettyLisaVPN" width={236} height={54} /></a><div className="private">Управление сообщениями</div></header><main className="workspace product-analytics campaign-page">
    <ReportNavigation current="messages" /><div className="section-title"><h1>Рассылки</h1><button disabled={busy} onClick={() => create()}>Создать рассылку</button></div>
    <p>Сообщения в приложении для зарегистрированных аккаунтов. DEMO не участвует. Показы учитываются по выдачам сообщения приложению. Нажмите «?» у показателя, чтобы узнать, как он считается.</p>
    {shared && <p className="notice">Общая база тестового и production API. Публикация из любого кабинета доступна всем подходящим клиентам обоих контуров. Для проверки используйте тестовую отправку на выбранный аккаунт.</p>}
    {error && <p className="notice" role="alert">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    <section className="panel campaign-list"><div className="section-title"><h2>Все рассылки</h2><button disabled={busy} onClick={() => void run(async () => { await refresh(); if (selected) { const data = await campaignRequest<Campaign>(`/${selected.id}`); setSelected(previous => previous?.id === data.id ? { ...previous, timeline: data.timeline } : previous); } })}>Обновить статистику</button></div>
      <p className="muted">Обновлено: {date(refreshed)} GMT+3 · автоматически раз в минуту. Статистика по уникальным аккаунтам, тесты исключены.</p>
      <div className="campaign-table"><table><thead><tr><th>Название</th><th>Статус</th><th><MetricHint label="Аудитория" text={metricHints.audience} /></th><th><MetricHint label="Показы" text={metricHints.delivered} /></th><th><MetricHint label="Подтверждено" text={metricHints.acknowledged} /></th><th><MetricHint label="Доля" text={metricHints.rate} /></th><th>Начало / окончание, GMT+3</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td><button disabled={busy} className="campaign-name" onClick={() => { if (canLeave()) void run(() => open(item.id)); }}>{item.name}</button></td><td>{statusLabels[item.status]}</td><td>{item.audience_count ?? "Нет данных"}</td><td>{item.delivered}</td><td>{item.acted ?? "Нет данных"}</td><td>{acknowledgementRate(item.delivered, item.acted ?? null)}</td><td>{campaignPeriod(item).join(" / ")}</td></tr>)}</tbody></table></div>
      {!items.length && <p>{refreshed ? "Рассылок пока нет." : "Загрузка…"}</p>}
      <div className="campaign-actions"><button disabled={busy || offset === 0} onClick={() => setOffset(offset - 50)}>Назад</button><span>Страница {offset / 50 + 1}</span><button disabled={busy || !more} onClick={() => setOffset(offset + 50)}>Далее</button></div>
    </section>
    {selected && <section className="panel campaign-chart-panel"><h2>Динамика: {selected.name}</h2>{selected.status === "WITHDRAWN" && selected.started_at === null ? <p>Рассылка отозвана до запуска.</p> : <CampaignTimeline key={selected.id} data={selected.timeline} audience={selected.audience_count} capturedAt={selected.audience_captured_at} />}</section>}
    {publication && content && <section className="panel campaign-editor"><div className="section-title"><h2>{locked ? "Опубликованное сообщение" : "Редактор рассылки"}</h2><button disabled={busy} onClick={() => create(true)}>Создать копию</button></div>
      <form onSubmit={event => { event.preventDefault(); void run(save); }}>
        <fieldset disabled={busy || locked}>
          <label>Название для оператора<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
          <div className="campaign-grid"><label>Тип<select value={publication.kind} onChange={event => change({ kind: event.target.value })}><option value="announcement">Новость</option><option value="update">Обновление</option><option value="promotion">Предложение</option></select></label>
            <label>Поведение<select value={publication.dismissal_mode} onChange={event => change({ dismissal_mode: event.target.value as Mode })}>{Object.entries(modeLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></div>
          <h3>Аудитория</h3><label>Аккаунты<select value={publication.user_ids === null ? "all" : "selected"} onChange={event => change({ user_ids: event.target.value === "all" ? null : [] })}><option value="all">Все подходящие зарегистрированные аккаунты</option><option value="selected">Указанные UUID аккаунтов</option></select></label>
          {publication.user_ids !== null && <label>UUID через запятую или пробел<textarea required value={userIdsText} onChange={event => { setUserIdsText(event.target.value); change({ user_ids: event.target.value.split(/[\s,]+/).filter(Boolean) }); }} /></label>}
          <div className="campaign-options"><span>Тарифы:</span>{["FREE", "PREMIUM", "PLATINUM"].map(plan => <label key={plan}><input type="checkbox" checked={publication.plans === null || publication.plans.includes(plan)} onChange={event => { const plans = publication.plans ?? ["FREE", "PREMIUM", "PLATINUM"]; const next = event.target.checked ? [...plans, plan] : plans.filter(item => item !== plan); change({ plans: next.length === 3 ? null : next }); }} />{plan}</label>)}</div>
          <p className="muted">Условия аккаунта, тарифа, платформы и версии применяются вместе при запросе приложения. Пустой выбор запрещён.</p>
          {Object.entries(campaignPlatforms).map(([id, platform]) => <div className="campaign-platform" key={id}><label><input type="checkbox" checked={id in publication.platforms} onChange={event => { const platforms = { ...publication.platforms }; if (event.target.checked) platforms[id] = { min_version: platform.minimum }; else delete platforms[id]; change({ platforms }); }} />{platform.name}</label>{publication.platforms[id] && <><label>От версии (включительно)<input required value={publication.platforms[id].min_version} onChange={event => change({ platforms: { ...publication.platforms, [id]: { ...publication.platforms[id], min_version: event.target.value } } })} /></label><label>До версии (не включая)<input placeholder="Без ограничения" value={publication.platforms[id].max_version_exclusive ?? ""} onChange={event => change({ platforms: { ...publication.platforms, [id]: { ...publication.platforms[id], max_version_exclusive: event.target.value || null } } })} /></label></>}</div>)}
          <h3>Сроки</h3><p className="muted">Ввод в часовом поясе браузера: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Пустое начало — сразу; пустое окончание — без срока.</p>
          <div className="campaign-grid">{(["starts_at", "expires_at"] as const).map(key => <label key={key}>{key === "starts_at" ? "Начало" : "Окончание"}<input type="datetime-local" value={localInput(publication[key])} onChange={event => change({ [key]: event.target.value ? new Date(event.target.value).toISOString() : null })} /></label>)}</div>
        </fieldset>
        <h3>Текст и предпросмотр</h3><label>Язык<select value={locale} onChange={event => setLocale(event.target.value)}>{Object.keys(publication.localizations).map(key => <option key={key}>{key}</option>)}</select></label>
        <fieldset disabled={busy || locked}>
          <div className="campaign-actions"><input aria-label="Новая локаль" placeholder="Например, en" value={newLocale} onChange={event => setNewLocale(event.target.value)} /><button type="button" disabled={!/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/.test(newLocale) || newLocale in publication.localizations || Object.keys(publication.localizations).length >= 10} onClick={() => { change({ localizations: { ...publication.localizations, [newLocale]: structuredClone(content) } }); setLocale(newLocale); setNewLocale(""); }}>Добавить перевод</button><button type="button" disabled={locale === publication.default_locale} onClick={() => { const next = { ...publication.localizations }; delete next[locale]; change({ localizations: next }); setLocale(publication.default_locale); }}>Удалить перевод</button></div>
          <label>Язык по умолчанию<select value={publication.default_locale} onChange={event => change({ default_locale: event.target.value })}>{Object.keys(publication.localizations).map(key => <option key={key}>{key}</option>)}</select></label>
          <label>Заголовок<input required maxLength={120} value={content.title} onChange={event => contentChange({ title: event.target.value })} /></label>
          <label>Текст<textarea required maxLength={3000} rows={6} value={content.blocks.map(block => block.type === "paragraph" ? block.text : block.items.join("\n")).join("\n\n")} onChange={event => contentChange({ blocks: [{ type: "paragraph", text: event.target.value }], fallback_text: event.target.value })} /></label>
          <label>Подпись закрытия<input required maxLength={60} value={content.dismiss_label} onChange={event => contentChange({ dismiss_label: event.target.value })} /></label>
          {content.links.map((link, index) => <div className="campaign-link" key={index}><label>Подпись ссылки<input required maxLength={60} value={link.label} onChange={event => contentChange({ links: content.links.map((item, i) => i === index ? { ...item, label: event.target.value } : item) })} /></label><label>HTTPS-адрес<input required type="url" pattern="https://.*" value={link.url} onChange={event => contentChange({ links: content.links.map((item, i) => i === index ? { ...item, url: event.target.value } : item) })} /></label><button type="button" onClick={() => contentChange({ links: content.links.filter((_, i) => i !== index) })}>Удалить</button></div>)}
          <button type="button" disabled={content.links.length >= 4} onClick={() => contentChange({ links: [...content.links, { label: "", url: "https://" }] })}>Добавить ссылку</button>
          <p className="muted">До четырёх ссылок. Для обязательного перехода нужна хотя бы одна ссылка в каждом переводе.</p>
        </fieldset>
        <aside className="campaign-preview" aria-label="Предпросмотр сообщения"><span className="muted">Предпросмотр · {locale} · {modeLabels[publication.dismissal_mode]}</span><h2>{content.title || "Заголовок сообщения"}</h2>{content.blocks.map((block, i) => block.type === "paragraph" ? <p key={i}>{block.text || "Текст сообщения"}</p> : <ul key={i}>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>)}{content.links.map((link, i) => <p key={i}><strong>{link.label}</strong><br /><span className="muted">{link.url}</span></p>)}<button type="button" disabled>{content.dismiss_label}</button><p className="muted">Макет содержания. Внешний вид зависит от приложения; ссылки здесь не открываются.</p></aside>
        {!locked && <button type="submit" disabled={busy || !dirty}>Сохранить черновик</button>}
      </form>
      {selected && <div className="campaign-controls"><p>Статус: {statusLabels[selected.status]} · версия черновика {selected.version}. {dirty && "Сначала сохраните изменения."}</p>
        {!locked && <><label>Тестовый аккаунт (UUID)<input value={testUser} onChange={event => setTestUser(event.target.value)} placeholder="UUID зарегистрированного аккаунта" /></label><p className="muted">Тест получает только этот аккаунт, независимо от выбранных тарифов и списка аккаунтов. Платформа, версия, текст и режим сохраняются. Срок теста — 24 часа. Сохранение изменений отзывает предыдущие тесты.</p><div className="campaign-actions"><button disabled={busy || dirty || !testUser.trim()} onClick={() => void run(() => action("test"))}>Отправить тест</button><button disabled={busy || dirty} onClick={() => void run(() => action("publish"))}>Опубликовать</button></div></>}
        <button disabled={busy || dirty || (!locked && !selected.tests.length)} onClick={() => void run(() => action("withdraw"))}>Отозвать {locked ? "рассылку и тесты" : "тесты"}</button>
        {selected.tests.length > 0 && <details><summary>Последние тестовые отправки (до 50)</summary>{selected.tests.map(test => <p key={test.message_id}>Аккаунт {test.user_id} · черновик {test.version} · {date(test.created_at)} GMT+3</p>)}</details>}
        {locked && <p className="muted">Опубликованный текст неизменяем. Для новой рассылки создайте копию. Отзыв прекращает новые выдачи и не удаляет статистику.</p>}
      </div>}
    </section>}
  </main></>;
}
