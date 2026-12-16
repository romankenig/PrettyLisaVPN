import { useEffect, useState } from "react";
import ReportNavigation from "./ReportNavigation";
import { campaignRequest } from "./campaigns";
import {
  payload,
  assign,
  term,
  emailError,
  emailScope,
  parseEmails,
  metrics,
  newArm,
  rub,
  status,
  type Draft,
  type Experiment,
} from "./experiments";

const date = (s: string) =>
  new Date(s).toLocaleString("ru", {
    timeZone: "Europe/Moscow",
    dateStyle: "short",
    timeStyle: "short",
  });
const local = (s: string) =>
  s
    ? new Date(Date.parse(s) - new Date(s).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
const fresh = (): Draft => ({
  name: "",
  starts: "",
  ends: "",
  countries: [],
  audience: "all",
  variants: [newArm("A")],
});
export default function Experiments() {
  const [items, setItems] = useState<Experiment[]>([]),
    [id, select] = useState(""),
    [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [updated, setUpdated] = useState("");
  const selected = items.find((i) => i.id === id);
  async function refresh() {
    try {
      setItems(await campaignRequest<Experiment[]>("/commerce"));
      setUpdated(date(new Date().toISOString()));
    } catch {
      setError("Не удалось обновить отчёт. Проверьте подключение.");
    }
  }
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 60000);
    return () => clearInterval(t);
  }, []);
  async function submit(
    action?: "stop" | "publish" | "preview" | "end_preview",
  ) {
    if (busy || (!action && emailError(draft?.emails))) return;
    if (
      !action &&
      draft &&
      draft.kind !== "promo" &&
      draft.variants.some(
        (v) => !v.packages.length || v.packages.some((p) => !p.USD && !p.RUB),
      )
    ) {
      setError("Укажите хотя бы одну цену для каждого пакета.");
      return;
    }
    if (
      action &&
      !confirm(
        {
          publish:
            "Опубликовать для выбранной аудитории" +
            (selected?.document.replaces ? " и остановить прошлую версию" : ""),
          stop: "Остановить",
          preview: "Показать только проверяющим. Платежи реальные",
          end_preview: "Завершить проверку",
        }[action] +
          " «" +
          selected?.document.name +
          "»?\n" +
          (action === "preview"
            ? Object.keys(selected?.document.testers ?? {}).join(", ")
            : emailScope(selected?.document.emails)),
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (action)
        await campaignRequest("/commerce/change", "POST", { id, action });
      else {
        select(
          await campaignRequest<string>("/commerce", "POST", payload(draft!)),
        );
        setDraft(null);
      }
      await refresh();
    } catch {
      setError(
        "Проверьте email, сроки, уникальность пакетов и кодов, сумму долей и способы оплаты. Изменение не подтверждено.",
      );
    } finally {
      setBusy(false);
    }
  }
  function update(change: (d: Draft) => void) {
    if (draft) {
      const copy = structuredClone(draft);
      change(copy);
      setDraft(copy);
    }
  }

  return (
    <>
      <header className="topbar">
        <a href="/dashboard/">
          <img
            src="/dashboard/logo.svg"
            alt="PrettyLisaVPN"
            width={236}
            height={54}
          />
        </a>
        <div className="private">Монетизация</div>
      </header>
      <main className="workspace product-analytics campaign-page">
        <ReportNavigation current="experiments" />
        <div className="section-title">
          <h1>A/B-тесты</h1>
          <button disabled={busy || !!draft} onClick={() => setDraft(fresh())}>
            Создать предложение
          </button>
        </div>
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <section className="panel campaign-list">
          <div className="section-title">
            <h2>Все предложения</h2>
            <button onClick={() => void refresh()}>Обновить статистику</button>
          </div>
          <p className="muted">
            Обновлено {updated || "—"} GMT+3 · раз в минуту. Один вариант
            действует как обычное предложение. Черновики скрыты от
            пользователей.
          </p>
          <div className="campaign-table">
            <table>
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Статус</th>
                  <th>Начало / окончание</th>
                  <th>Варианты</th>
                  <th>Показы</th>
                  <th>Покупатели</th>
                  <th>Выручка</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <button
                        className="campaign-name"
                        onClick={() => select(i.id)}
                      >
                        {i.document.name}
                      </button>
                      {i.document.emails && (
                        <div>{emailScope(i.document.emails)}</div>
                      )}
                    </td>
                    <td>{status(i)}</td>
                    <td>
                      {date(i.document.starts)} /{" "}
                      {i.stopped || i.document.ends
                        ? date(i.stopped ?? i.document.ends)
                        : "Бессрочно"}
                    </td>
                    <td>{i.document.variants.length}</td>
                    <td>{i.stats.reduce((n, m) => n + m.seen, 0)}</td>
                    <td>{i.stats.reduce((n, m) => n + m.buyers, 0)}</td>
                    <td>{rub(i.stats.reduce((n, m) => n + m.revenue, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {updated && !items.length && (
            <p>Предложений пока нет. Действуют обычные условия оплаты.</p>
          )}
        </section>
        {selected && (
          <section className="panel campaign-list">
            <h2>{selected.document.name}</h2>
            {selected.document.emails ? (
              <details>
                <summary>{emailScope(selected.document.emails)}</summary>
                <p style={{ overflowWrap: "anywhere" }}>
                  {selected.document.emails.join(", ")}
                </p>
              </details>
            ) : (
              <p>{emailScope(null)}</p>
            )}
            <p>
              Первые показы по дням, GMT+3. Воронка по уникальным аккаунтам.
              Выручка по подтверждённым платежам в RUB до комиссий и возвратов.
            </p>
            <div className="campaign-table">
              <table>
                <thead>
                  <tr>
                    {[
                      "Вариант",
                      "Доля",
                      "Показы",
                      "Начали оплату",
                      "Покупатели",
                      "Подарки",
                      "Конверсия",
                      "95% интервал",
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selected.document.variants.map((v, i) => {
                    const m = selected.stats.find((x) => x.variant === i),
                      k = metrics(m);
                    return (
                      <tr key={i}>
                        <td>{v.name}</td>
                        <td>{v.weight}%</td>
                        <td>{m?.seen ?? 0}</td>
                        <td>{m?.started ?? 0}</td>
                        <td>{m?.buyers ?? 0}</td>
                        <td>{m?.grants ?? 0}</td>
                        <td>{k.rate}</td>
                        <td>{k.range}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <h3>Выручка</h3>
            <div className="campaign-table">
              <table>
                <thead>
                  <tr>
                    {[
                      "Вариант",
                      "Платежи",
                      "По коду",
                      "Скидки",
                      "Выручка",
                      "Средний чек",
                      "На аккаунт",
                      "В пересчёте на месяц",
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selected.document.variants.map((v, i) => {
                    const m = selected.stats.find((x) => x.variant === i),
                      k = metrics(m);
                    return (
                      <tr key={i}>
                        <td>{v.name}</td>
                        <td>{m?.payments ?? 0}</td>
                        <td>{m?.uses ?? 0}</td>
                        <td>{rub(m?.discount ?? 0)}</td>
                        <td>{rub(m?.revenue ?? 0)}</td>
                        <td>{k.average}</td>
                        <td>{k.perUser}</td>
                        <td>{rub(m?.monthly ?? 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ExperimentChart key={selected.id} item={selected} />
            {selected.codes.length > 0 && (
              <>
                <h3>Промокоды</h3>
                <div className="campaign-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Вариант</th>
                        <th>Код</th>
                        <th>Оплачено</th>
                        <th>В ожидании</th>
                        <th>Выручка</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.codes.map((c) => (
                        <tr key={c.variant + c.code}>
                          <td>{selected.document.variants[c.variant].name}</td>
                          <td>{c.code}</td>
                          <td>{c.paid}</td>
                          <td>{c.pending}</td>
                          <td>{rub(c.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <h3>Условия</h3>
            <p>
              Приоритет {selected.document.priority ?? 0} ·{" "}
              {selected.document.traffic ?? 100}% аудитории
            </p>
            {selected.document.replaces && (
              <button onClick={() => select(selected.document.replaces!)}>
                Предыдущая версия
              </button>
            )}
            {Object.keys(selected.document.testers ?? {}).length > 0 && (
              <details>
                <summary>Проверяющие и варианты</summary>
                {Object.entries(selected.document.testers!).map(
                  ([email, index]) => (
                    <p key={email}>
                      {email} → {selected.document.variants[index]?.name}
                    </p>
                  ),
                )}
              </details>
            )}
            {selected.document.variants.map((v) => (
              <p key={v.name}>
                <strong>{v.name}</strong> ·{" "}
                {selected.document.kind === "promo"
                  ? "Текущая месячная цена"
                  : v.packages
                      .map(
                        (p) =>
                          term(p) +
                          " · " +
                          [
                            p.RUB ? rub(p.RUB) : "",
                            p.USD ? "$" + p.USD / 100 : "",
                          ]
                            .filter(Boolean)
                            .join(" / "),
                      )
                      .join(", ")}{" "}
                {v.confirm_payment
                  ? " · с подтверждением"
                  : " · прямой переход"}
                {v.promos.map(
                  (p) =>
                    " · " +
                    p.code +
                    " −" +
                    (p.percent
                      ? p.percent + "%"
                      : p.fixed / 100 + " " + p.currency),
                )}
              </p>
            ))}
            <div className="campaign-actions">
              <button
                disabled={!!draft}
                onClick={() =>
                  setDraft({
                    ...selected.document,
                    replaces: null,
                    preview_live: false,
                    name: selected.document.name + " (копия)",
                    starts: "",
                    ends: "",
                  })
                }
              >
                Создать копию
              </button>
              {!selected.stopped && selected.published && (
                <button
                  disabled={!!draft}
                  onClick={() =>
                    setDraft({
                      ...structuredClone(selected.document),
                      replaces: selected.id,
                      starts: new Date().toISOString(),
                    })
                  }
                >
                  Редактировать с историей
                </button>
              )}
              {!selected.stopped &&
                !selected.published &&
                !!Object.keys(selected.document.testers ?? {}).length && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void submit(
                        selected.document.preview_live
                          ? "end_preview"
                          : "preview",
                      )
                    }
                  >
                    {selected.document.preview_live
                      ? "Завершить проверку"
                      : "Проверить на своих аккаунтах"}
                  </button>
                )}
              {!selected.stopped && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void submit(selected.published ? "stop" : "publish")
                  }
                >
                  {selected.published
                    ? "Остановить"
                    : "Запустить по расписанию"}
                </button>
              )}
            </div>
          </section>
        )}
        {draft && (
          <form
            className="panel campaign-editor"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <h2>{draft.replaces ? "Новая версия" : "Новое предложение"}</h2>
            <div className="campaign-grid">
              <label>
                Тип
                <select
                  value={draft.kind ?? "experiment"}
                  onChange={(e) =>
                    update((d) => {
                      d.kind = e.target.value as Draft["kind"];
                      if (d.kind !== "promo")
                        for (const arm of d.variants)
                          if (!arm.packages.length)
                            arm.packages = newArm("").packages;
                    })
                  }
                >
                  <option value="experiment">A/B-тест</option>
                  <option value="tariff">Тариф и пакеты</option>
                  <option value="promo">Промокоды на базовый месяц</option>
                </select>
              </label>
              <label>
                Приоритет
                <input
                  type="number"
                  value={draft.priority ?? 0}
                  onChange={(e) =>
                    update((d) => {
                      d.priority = +e.target.value;
                    })
                  }
                />
              </label>
              <label>
                Охват, %
                <input
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.01"
                  value={draft.traffic ?? 100}
                  onChange={(e) =>
                    update((d) => {
                      d.traffic = +e.target.value;
                    })
                  }
                />
              </label>
            </div>
            <p>
              При пересечении побеждает больший приоритет, затем более свежая
              публикация. Без даты окончания предложение действует до остановки.
            </p>
            <label>
              Название
              <input
                required
                maxLength={120}
                value={draft.name}
                onChange={(e) => update((d) => (d.name = e.target.value))}
              />
            </label>
            <div className="campaign-grid">
              {(["starts", "ends"] as const).map((k) => (
                <label key={k}>
                  {k === "starts" ? "Начало" : "Окончание"} ·{" "}
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}
                  <input
                    required={k === "starts"}
                    type="datetime-local"
                    value={local(draft[k])}
                    onChange={(e) =>
                      update(
                        (d) =>
                          (d[k] = e.target.value
                            ? new Date(e.target.value).toISOString()
                            : ""),
                      )
                    }
                  />
                </label>
              ))}
              <label>
                Покупки
                <select
                  value={draft.audience}
                  onChange={(e) =>
                    update(
                      (d) => (d.audience = e.target.value as Draft["audience"]),
                    )
                  }
                >
                  <option value="all">Все</option>
                  <option value="first">Первая</option>
                  <option value="repeat">Повторная</option>
                </select>
              </label>
              <label>
                Страны регистрации через запятую, пусто для всех
                <input
                  defaultValue={draft.countries.join(",")}
                  onChange={(e) =>
                    update(
                      (d) =>
                        (d.countries = e.target.value
                          .toUpperCase()
                          .split(/[, ]+/)
                          .filter(Boolean)),
                    )
                  }
                />
              </label>
            </div>
            <label>
              <input
                type="checkbox"
                checked={draft.emails != null}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  if (
                    !enabled &&
                    draft.emails?.length &&
                    !confirm(
                      "Снять ограничение по email? Предложение станет доступно всей выбранной аудитории.",
                    )
                  )
                    return;
                  update((d) => {
                    d.emails = enabled ? [] : null;
                  });
                }}
              />
              Только указанные email
            </label>
            {draft.emails != null && (
              <>
                <label>
                  Email аккаунтов, через запятую или с новой строки
                  <textarea
                    required
                    rows={4}
                    spellCheck={false}
                    autoComplete="off"
                    defaultValue={draft.emails.join("\n")}
                    onChange={(e) =>
                      update((d) => {
                        d.emails = parseEmails(e.target.value);
                      })
                    }
                  />
                </label>
                <p>
                  Укажите адрес из профиля. Фильтры страны и покупок также
                  действуют.
                </p>
                {emailError(draft.emails) ? (
                  <p role="alert">{emailError(draft.emails)}</p>
                ) : (
                  <p>{emailScope(draft.emails)}</p>
                )}
              </>
            )}
            <details>
              <summary>Фильтры аудитории и исключения</summary>
              <div className="campaign-grid">
                {(
                  [
                    "platforms",
                    "languages",
                    "plans",
                    "sources",
                    "exclude",
                  ] as const
                ).map((k) => (
                  <label key={k}>
                    {
                      {
                        platforms: "Активные платформы",
                        languages: "Языки сайта",
                        plans: "Тарифы",
                        sources: "Источники перехода",
                        exclude: "Исключить email",
                      }[k]
                    }
                    <input
                      placeholder={
                        {
                          platforms: "ANDROID, WINDOWS, IOS, CHROME_EXTENSION",
                          languages: "ru, en",
                          plans: "FREE, PREMIUM, PLATINUM",
                          sources: "partner, blog",
                          exclude: "email",
                        }[k]
                      }
                      defaultValue={draft[k]?.join(", ")}
                      onChange={(e) =>
                        update((d) => {
                          d[k] = parseEmails(e.target.value).map((v) =>
                            k === "platforms" || k === "plans"
                              ? v.toUpperCase()
                              : v,
                          );
                        })
                      }
                    />
                  </label>
                ))}
                {(["registered_from", "registered_until"] as const).map((k) => (
                  <label key={k}>
                    {k === "registered_from"
                      ? "Регистрация с"
                      : "Регистрация до"}
                    <input
                      type="datetime-local"
                      value={local(draft[k] ?? "")}
                      onChange={(e) =>
                        update((d) => {
                          d[k] = e.target.value
                            ? new Date(e.target.value).toISOString()
                            : null;
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  Дней после окончания Premium, минимум
                  <input
                    type="number"
                    min="0"
                    value={draft.expired_days ?? ""}
                    onChange={(e) =>
                      update((d) => {
                        d.expired_days = e.target.value
                          ? +e.target.value
                          : null;
                      })
                    }
                  />
                </label>
              </div>
            </details>
            <p>
              Для проверки распределите свои email по вариантам. Предварительный
              запуск доступен после сохранения, независимо от дат и фильтров.
              Платежи реальные. Проверочные показы и покупки не попадают в
              отчёт.
            </p>
            <p>
              Сумма долей должна составлять 100%. Для тарифа или промокодов
              оставьте один вариант. Пустая цена отключает валюту. Для СБП
              Platega нужны целые рубли. Автопродление фиксирует сумму со
              скидкой на весь договор. Временная скидка доступна для разовых
              покупок. Скидка 100% выдаёт Premium без списания. Фактические
              способы оплаты зависят от провайдера.
            </p>
            {draft.variants.map((v, i) => (
              <fieldset key={i}>
                <h3>Вариант {i + 1}</h3>
                <label>
                  Подтверждать итоговую сумму перед переходом к оплате
                  <input
                    type="checkbox"
                    checked={v.confirm_payment}
                    onChange={(e) =>
                      update(
                        (d) =>
                          (d.variants[i].confirm_payment = e.target.checked),
                      )
                    }
                  />
                </label>
                <div className="campaign-grid">
                  <label>
                    Название
                    <input
                      required
                      value={v.name}
                      onChange={(e) =>
                        update((d) => (d.variants[i].name = e.target.value))
                      }
                    />
                  </label>
                  <label>
                    Доля, %
                    <input
                      type="number"
                      required
                      min={0.0001}
                      step="any"
                      max={100}
                      value={v.weight}
                      onChange={(e) =>
                        update((d) => (d.variants[i].weight = +e.target.value))
                      }
                    />
                  </label>
                </div>
                <div className="campaign-grid">
                  {(["testers", "assignments"] as const).map((key) => (
                    <label key={key}>
                      {key === "testers"
                        ? "Предварительная проверка · email"
                        : "Закрепить вариант после публикации · email"}
                      <textarea
                        rows={2}
                        defaultValue={Object.entries(draft[key] ?? {})
                          .filter(([, value]) => value === i)
                          .map(([email]) => email)
                          .join("\n")}
                        onChange={(e) =>
                          update((d) => {
                            const list = parseEmails(e.target.value);
                            const conflict = list.some(
                              (a) =>
                                Object.hasOwn(d[key] ?? {}, a) &&
                                d[key]?.[a] !== i,
                            );
                            e.target.setCustomValidity(
                              conflict
                                ? "Адрес уже указан в другом варианте"
                                : list.length
                                  ? emailError(list)
                                  : "",
                            );
                            if (!conflict) assign(d, key, i, list);
                          })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={v.stack ?? false}
                      onChange={(e) =>
                        update((d) => {
                          d.variants[i].stack = e.target.checked;
                        })
                      }
                    />{" "}
                    Суммировать скидки последовательно
                  </label>
                </div>
                <div className="campaign-actions">
                  {["SBP", "MIR", "BANK_CARD", "CRYPTO", "ALIPAY_WECHAT"].map(
                    (route) => (
                      <label key={route}>
                        <input
                          type="checkbox"
                          checked={v.routes.includes(route)}
                          onChange={(e) =>
                            update((d) => {
                              d.variants[i].routes = e.target.checked
                                ? [...v.routes, route]
                                : v.routes.filter((r) => r !== route);
                            })
                          }
                        />
                        {route}
                      </label>
                    ),
                  )}
                </div>
                {draft.kind !== "promo" && (
                  <>
                    {v.packages.map((p, j) => (
                      <div className="campaign-actions" key={j}>
                        <label>
                          Метка
                          <input
                            value={p.label ?? ""}
                            onChange={(e) =>
                              update((d) => {
                                d.variants[i].packages[j].label =
                                  e.target.value;
                              })
                            }
                          />
                        </label>
                        <label>
                          Единица
                          <select
                            value={p.unit ?? "month"}
                            onChange={(e) =>
                              update((d) => {
                                d.variants[i].packages[j].unit = e.target
                                  .value as typeof p.unit;
                              })
                            }
                          >
                            <option value="day">Дни</option>
                            <option value="week">Недели</option>
                            <option value="month">Месяцы</option>
                            <option value="year">Годы</option>
                          </select>
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={p.recurring ?? false}
                            onChange={(e) =>
                              update((d) => {
                                d.variants[i].packages[j].recurring =
                                  e.target.checked;
                              })
                            }
                          />{" "}
                          Автопродление на тот же срок с той же суммой (месяцы
                          или годы)
                        </label>
                        {(["months", "RUB", "USD"] as const).map((k) => (
                          <label key={k}>
                            {k === "months" ? "Срок" : "Итого, " + k}
                            <input
                              type="number"
                              required={k === "months"}
                              min={k === "months" ? 1 : 0.01}
                              step={k === "months" ? 1 : 0.01}
                              defaultValue={
                                k === "months"
                                  ? p.months
                                  : p[k]
                                    ? p[k] / 100
                                    : ""
                              }
                              onChange={(e) =>
                                update(
                                  (d) =>
                                    (d.variants[i].packages[j][k] = Math.round(
                                      +e.target.value *
                                        (k === "months" ? 1 : 100),
                                    )),
                                )
                              }
                            />
                          </label>
                        ))}
                        <label>
                          Рекомендовать
                          <input
                            type="checkbox"
                            checked={p.recommended}
                            onChange={(e) =>
                              update((d) =>
                                d.variants[i].packages.forEach(
                                  (item, n) =>
                                    (item.recommended =
                                      n === j && e.target.checked),
                                ),
                              )
                            }
                          />
                        </label>
                        <span>{term(p)}</span>
                      </div>
                    ))}
                    <div className="campaign-actions">
                      <button
                        type="button"
                        onClick={() =>
                          update((d) =>
                            d.variants[i].packages.push(newArm("").packages[0]),
                          )
                        }
                      >
                        Добавить пакет
                      </button>
                      {v.packages.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            update((d) => d.variants[i].packages.pop())
                          }
                        >
                          Убрать последний пакет
                        </button>
                      )}
                    </div>
                  </>
                )}
                {v.promos.map((c, j) => (
                  <div key={j} className="campaign-grid">
                    <label>
                      Промокод
                      <input
                        required
                        pattern="[A-Z0-9_\-]{3,32}"
                        value={c.code}
                        onChange={(e) =>
                          update(
                            (d) =>
                              (d.variants[i].promos[j].code =
                                e.target.value.toUpperCase()),
                          )
                        }
                      />
                    </label>
                    <label>
                      Скидка
                      <select
                        value={c.currency ?? "%"}
                        onChange={(e) =>
                          update((d) =>
                            Object.assign(
                              d.variants[i].promos[j],
                              e.target.value === "%"
                                ? { currency: null, fixed: 0, percent: 10 }
                                : {
                                    currency: e.target.value,
                                    fixed: 100,
                                    percent: 0,
                                  },
                            ),
                          )
                        }
                      >
                        <option>%</option>
                        <option>RUB</option>
                        <option>USD</option>
                      </select>
                    </label>
                    <label>
                      Размер скидки
                      <input
                        required
                        type="number"
                        min={c.currency ? 0.01 : 1}
                        step={c.currency ? 0.01 : 1}
                        value={c.currency ? c.fixed / 100 : c.percent}
                        onChange={(e) =>
                          update(
                            (d) =>
                              (d.variants[i].promos[j][
                                c.currency ? "fixed" : "percent"
                              ] = Math.round(
                                +e.target.value * (c.currency ? 100 : 1),
                              )),
                          )
                        }
                      />
                    </label>
                    <label>
                      Сроки в месяцах через запятую, пусто для всех
                      <input
                        defaultValue={c.months.join(",")}
                        onChange={(e) =>
                          update(
                            (d) =>
                              (d.variants[i].promos[j].months = e.target.value
                                .split(/[, ]+/)
                                .filter(Boolean)
                                .map(Number)),
                          )
                        }
                      />
                    </label>
                    <label>
                      Первые N покупок аккаунта (разовые платежи)
                      <input
                        type="number"
                        min={1}
                        placeholder="Без ограничения"
                        value={c.first_payments ?? ""}
                        onChange={(e) =>
                          update((d) => {
                            d.variants[i].promos[j].first_payments = e.target
                              .value
                              ? +e.target.value
                              : null;
                          })
                        }
                      />
                    </label>
                    <label>
                      Приоритет скидки
                      <input
                        type="number"
                        value={c.priority ?? 0}
                        onChange={(e) =>
                          update((d) => {
                            d.variants[i].promos[j].priority = +e.target.value;
                          })
                        }
                      />
                    </label>
                    {(["limit", "per_account"] as const).map((k) => (
                      <label key={k}>
                        {k === "limit" ? "Всего применений" : "На аккаунт"}
                        <input
                          placeholder="Без лимита"
                          type="number"
                          min={1}
                          value={c[k] ?? ""}
                          onChange={(e) =>
                            update(
                              (d) =>
                                (d.variants[i].promos[j][k] = e.target.value
                                  ? +e.target.value
                                  : null),
                            )
                          }
                        />
                      </label>
                    ))}
                    <label>
                      Только первая покупка
                      <input
                        type="checkbox"
                        checked={c.first_only}
                        onChange={(e) =>
                          update(
                            (d) =>
                              (d.variants[i].promos[j].first_only =
                                e.target.checked),
                          )
                        }
                      />
                    </label>
                    <label>
                      Применить автоматически
                      <input
                        type="checkbox"
                        checked={c.automatic}
                        onChange={(e) =>
                          update(
                            (d) =>
                              (d.variants[i].promos[j].automatic =
                                e.target.checked),
                          )
                        }
                      />
                    </label>
                  </div>
                ))}
                <div className="campaign-actions">
                  <button
                    type="button"
                    onClick={() =>
                      update((d) =>
                        d.variants[i].promos.push({
                          code: "",
                          limit: 100,
                          per_account: 1,
                          percent: 10,
                          fixed: 0,
                          currency: null,
                          months: [],
                          first_only: false,
                          automatic: false,
                        }),
                      )
                    }
                  >
                    Добавить промокод
                  </button>
                  {v.promos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => update((d) => d.variants[i].promos.pop())}
                    >
                      Убрать последний код
                    </button>
                  )}
                </div>
              </fieldset>
            ))}
            <div className="campaign-actions">
              <button
                type="button"
                onClick={() =>
                  update((d) =>
                    d.variants.push(
                      newArm(String.fromCharCode(65 + d.variants.length)),
                    ),
                  )
                }
              >
                Добавить вариант
              </button>
              {draft.variants.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    update((d) => {
                      const removed = d.variants.length - 1;
                      d.variants.pop();
                      for (const key of ["testers", "assignments"] as const)
                        assign(d, key, removed, []);
                    })
                  }
                >
                  Убрать последний вариант
                </button>
              )}
              <button
                type="submit"
                disabled={
                  busy ||
                  !!emailError(draft.emails) ||
                  Math.abs(
                    draft.variants.reduce((n, v) => n + v.weight, 0) - 100,
                  ) > 1e-8
                }
              >
                Сохранить черновик
              </button>
              <button type="button" onClick={() => setDraft(null)}>
                Отмена
              </button>
            </div>
          </form>
        )}
      </main>
    </>
  );
}

function ExperimentChart({ item }: { item: Experiment }) {
  const options = {
    seen: "Показы",
    started: "Начали оплату",
    buyers: "Покупатели",
    revenue: "Выручка",
  };
  const [metric, choose] = useState<keyof typeof options>("seen");
  const days = [...new Set(item.days.map((d) => d.day))].sort();
  if (!days.length) return <p>График появится после первых показов.</p>;
  const colors = [
    "#6024d9",
    "#087885",
    "#b04c00",
    "#ca3175",
    "#166534",
    "#264baf",
    "#8c5c00",
    "#9c27b0",
    "#3e5962",
    "#9f1239",
  ];
  const data = new Map(
    item.days.map((m) => [m.day + ":" + m.variant, m[metric]]),
  );
  const peak = item.days.reduce((n, m) => Math.max(n, m[metric]), 1);
  const format = (n: number) =>
    metric === "revenue" ? rub(n) : n.toLocaleString("ru");
  const x = (j: number) =>
    days.length === 1 ? 550 : 120 + (j * 840) / (days.length - 1);
  const y = (n: number) => 206 - (180 * n) / peak;
  return (
    <section>
      <h3>Динамика по дате первого показа</h3>
      <div className="campaign-actions">
        {(Object.keys(options) as (keyof typeof options)[]).map((k) => (
          <button
            type="button"
            aria-pressed={metric === k}
            key={k}
            onClick={() => choose(k)}
          >
            {metric === k ? "✓ " : ""}
            {options[k]}
          </button>
        ))}
      </div>
      <svg
        role="img"
        aria-label={options[metric]}
        viewBox="0 0 1000 248"
        width="100%"
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line
              x1="120"
              x2="960"
              y1={y(peak * f)}
              y2={y(peak * f)}
              stroke="#d3d5de"
            />
            <text x="110" y={y(peak * f) + 5} textAnchor="end" fontSize="13">
              {format(peak * f)}
            </text>
          </g>
        ))}
        {item.document.variants.map((v, i) => (
          <g key={i}>
            <polyline
              fill="none"
              stroke={colors[i]}
              strokeWidth="3"
              points={days
                .map((day, j) => x(j) + "," + y(data.get(day + ":" + i) ?? 0))
                .join(" ")}
            />
            {days.map((day, j) => {
              const n = data.get(day + ":" + i) ?? 0;
              return (
                <circle key={day} cx={x(j)} cy={y(n)} r="5" fill={colors[i]}>
                  <title>
                    {day} · {v.name} · {format(n)}
                  </title>
                </circle>
              );
            })}
          </g>
        ))}
        {days.map(
          (day, j) =>
            j % Math.ceil(days.length / 7) === 0 && (
              <text
                key={day}
                x={x(j)}
                y="233"
                textAnchor="middle"
                fontSize="13"
              >
                {day.slice(5).split("-").reverse().join(".")}
              </text>
            ),
        )}
      </svg>
      <div className="campaign-actions">
        {item.document.variants.map((v, i) => (
          <span key={i}>
            <svg height="12" width="18">
              <circle cx="6" cy="6" r="6" fill={colors[i]} />
            </svg>
            {v.name}
          </span>
        ))}
      </div>
    </section>
  );
}
