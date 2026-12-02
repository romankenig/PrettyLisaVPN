import { useState } from "react";
import {
  emptyTraffic,
  normalizeMask,
  refreshServices,
  routingPolicy,
  type TrafficMode,
  type TrafficSelection,
  type TrafficService,
} from "../../../packages/client-routing/traffic";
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
  const selection = value ?? emptyTraffic();
  const t = (key: Parameters<typeof translate>[0]) => translate(key, language);
  const [draft, setDraft] = useState<TrafficSelection | null>(null);
  const [services, setServices] = useState<TrafficService[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function commit(next: TrafficSelection) {
    setBusy(true);
    setFailed(false);
    try {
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
    setDraft(structuredClone(selection));
    setBusy(true);
    setFailed(false);
    try {
      const available = await catalog();
      setServices(available);
      setDraft(refreshServices(selection, available));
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
        <button disabled={disabled || busy} onClick={() => void edit()}>
          {t("trafficServices")}
        </button>
      )}
      {draft && list && (
        <div>
          {services
            .concat(
              list.services.filter(
                (saved) => !services.some((s) => s.id === saved.id),
              ),
            )
            .map((service) => (
              <label key={service.id}>
                <input
                  type="checkbox"
                  checked={list.services.some((s) => s.id === service.id)}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      [mode]: {
                        ...list,
                        services: event.target.checked
                          ? [...list.services, service]
                          : list.services.filter((s) => s.id !== service.id),
                      },
                    })
                  }
                />
                {service.name}
              </label>
            ))}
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
          <button disabled={busy} onClick={() => void commit(draft)}>
            {t("trafficSave")}
          </button>
          <button disabled={busy} onClick={() => setDraft(null)}>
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
  const selection = value ?? emptyTraffic();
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
