import { useRef, useState } from "react";
import {
  normalizeMask,
  refreshServices,
  routingPolicy,
  type TrafficMode,
  type TrafficSelection,
  type TrafficService,
} from "../../../packages/client-routing/traffic";
import { serviceGroups } from "./serviceGroups";
import { ServiceIcon } from "./ServiceIcon";
import { initialTraffic, seedDefaults } from "./trafficDefaults";
import { translate, type Language } from "./i18n";

export function TrafficSettings({
  value,
  language,
  disabled,
  demo,
  catalog,
  save,
}: {
  value?: TrafficSelection;
  language: Language;
  disabled: boolean;
  demo: boolean;
  catalog(): Promise<TrafficService[]>;
  save(value: TrafficSelection): Promise<void>;
}) {
  const selection = value ?? initialTraffic();
  const t = (key: Parameters<typeof translate>[0]) => translate(key, language);
  const [draft, setDraft] = useState<TrafficSelection | null>(null);
  const [services, setServices] = useState<TrafficService[]>([]);
  const editEpoch = useRef(0);
  function close() {
    editEpoch.current++;
    setDraft(null);
    trigger.current?.focus();
  }
  const trigger = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function commit(next: TrafficSelection) {
    setBusy(true);
    setFailed(false);
    try {
      if (next.preset_defaults && next.mode !== "all") {
        const available = await catalog();
        setServices(available);
        next = seedDefaults(next, available);
      }
      routingPolicy(next);
      await save(next);
      setDraft(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  async function edit() {
    const epoch = ++editEpoch.current;
    setQuery("");
    setDraft(structuredClone(selection));
    setBusy(true);
    setFailed(false);
    try {
      const available = await catalog();
      if (epoch !== editEpoch.current) return;
      setServices(available);
      setDraft(refreshServices(seedDefaults(selection, available), available));
    } catch {
      setServices([]);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const mode = draft?.mode === "exclude" ? "exclude" : "include";
  const list = draft?.[mode];
  return (
    <section className="card traffic-settings">
      <h2>{t("trafficTitle")}</h2>
      {busy && (
        <p role="status">
          <span className="loading-spinner" aria-hidden="true" />
          {t("working")}
        </p>
      )}
      <select
        aria-label={t("trafficTitle")}
        value={demo ? "all" : selection.mode}
        disabled={disabled || busy || demo}
        onChange={(event) =>
          void commit({ ...selection, mode: event.target.value as TrafficMode })
        }
      >
        <option value="all">{t("trafficAll")}</option>
        <option value="include">{t("trafficInclude")}</option>
        <option value="exclude">{t("trafficExclude")}</option>
      </select>
      {!demo && selection.mode !== "all" && (
        <button
          className="service-trigger"
          aria-haspopup="dialog"
          ref={trigger}
          aria-expanded={Boolean(draft)}
          aria-controls="traffic-service-menu"
          disabled={disabled || busy}
          onClick={() => (draft ? close() : void edit())}
        >
          {t("trafficServices")} (
          {
            selection[selection.mode === "exclude" ? "exclude" : "include"]
              .services.length
          }
          ) ▾
        </button>
      )}
      {draft && list && (
        <div
          id="traffic-service-menu"
          className="service-menu"
          role="dialog"
          aria-label={t("trafficServices")}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              close();
            }
          }}
        >
          <input
            autoFocus
            type="search"
            aria-label={t("serviceSearch")}
            placeholder={t("serviceSearch")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="service-options">
            {serviceGroups(
              services.concat(
                list.services.filter(
                  (saved) => !services.some((s) => s.id === saved.id),
                ),
              ),
              mode,
              language,
              list.services.map((s) => s.id),
            ).map((group) => {
              const matches = group.services.filter((service) =>
                service.name
                  .toLocaleLowerCase(language)
                  .includes(query.toLocaleLowerCase(language)),
              );
              return (
                matches.length > 0 && (
                  <fieldset key={group.key}>
                    <legend>
                      {t(
                        group.key === "selected"
                          ? "servicesSelected"
                          : group.key === "top"
                            ? "servicesPopular"
                            : "servicesOther",
                      )}
                    </legend>
                    {matches.map((service) => (
                      <label className="service-option" key={service.id}>
                        <input
                          type="checkbox"
                          checked={list.services.some(
                            (s) => s.id === service.id,
                          )}
                          disabled={busy}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              preset_defaults: false,
                              [mode]: {
                                ...list,
                                services: event.target.checked
                                  ? [...list.services, service]
                                  : list.services.filter(
                                      (s) => s.id !== service.id,
                                    ),
                              },
                            })
                          }
                        />
                        <ServiceIcon name={service.icon} />
                        <span className="service-name">{service.name}</span>
                      </label>
                    ))}
                  </fieldset>
                )
              );
            })}
          </div>
          {list.masks.map((mask) => (
            <div key={mask}>
              {mask}{" "}
              <button
                disabled={busy}
                aria-label={t("trafficRemove") + " " + mask}
                onClick={() =>
                  setDraft({
                    ...draft,
                    [mode]: {
                      ...list,
                      masks: list.masks.filter((m) => m !== mask),
                    },
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <input
            aria-label={t("trafficMask")}
            placeholder="example.com / *.example.com"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <button
            disabled={busy}
            onClick={() => {
              try {
                const mask = normalizeMask(input);
                setDraft({
                  ...draft,
                  [mode]: {
                    ...list,
                    masks: [...new Set([...list.masks, mask])],
                  },
                });
                setInput("");
                setFailed(false);
              } catch {
                setFailed(true);
              }
            }}
          >
            {t("trafficAdd")}
          </button>
          <button
            disabled={busy}
            onClick={() => void commit({ ...draft, preset_defaults: false })}
          >
            {t("trafficSave")}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              close();
            }}
          >
            {t("trafficClose")}
          </button>
        </div>
      )}
      {failed && <p role="alert">{t("trafficError")}</p>}
      <p className="muted">{t("scopeDetail")}</p>
    </section>
  );
}

export function AutomaticRouteSetting({
  value,
  language,
  disabled,
  save,
}: {
  value?: TrafficSelection;
  language: Language;
  disabled: boolean;
  save(value: TrafficSelection): Promise<void>;
}) {
  const selection = value ?? initialTraffic();
  const t = (key: Parameters<typeof translate>[0]) => translate(key, language);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function change(automatic_route: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      await save({ ...selection, automatic_route });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card traffic-settings">
      <label>
        <input
          type="checkbox"
          checked={selection.automatic_route !== false}
          disabled={disabled || busy}
          onChange={(event) => void change(event.target.checked)}
        />
        {t("automaticRoute")}
      </label>
      <p className="muted">{t("automaticRouteHelp")}</p>
      {failed && <p role="alert">{t("trafficError")}</p>}
    </section>
  );
}
