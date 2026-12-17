import { useEffect, useRef, useState } from "react";
import { report, resolveRemote } from "./remote";
import { emptyTraffic, type TrafficService } from "./traffic";
import { labels } from "./remoteLabels";
import "./remote.css";

type Rules = ReturnType<typeof report>["rules"];
type Change = { revision: number; rules: Rules };
type Snapshot = Change & { available: string[]; pending: boolean };
type Props = {
  name: string;
  language: string;
  methods: readonly { id: string; name: string }[];
  request: (change?: Change) => Promise<unknown>;
  catalog: () => Promise<TrafficService[]>;
  close: () => void;
};

function parse(value: unknown, catalog: TrafficService[]) {
  const snapshot = value as Snapshot;
  if (snapshot.revision === 0) return null;
  if (
    !Number.isSafeInteger(snapshot.revision) ||
    snapshot.revision < 1 ||
    typeof snapshot.pending !== "boolean" ||
    !Array.isArray(snapshot.available) ||
    !snapshot.available.length ||
    !snapshot.available.every((id) => typeof id === "string")
  )
    throw Error("INVALID_PREFERENCES");
  resolveRemote(
    { ...snapshot, pending: true },
    emptyTraffic(),
    catalog,
    snapshot.available,
  );
  return snapshot;
}

function toggle(ids: readonly string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

// The parent keys the editor by session and device. Popup refreshes must preserve unsaved edits.
export function RemoteEditor({
  name,
  language,
  methods,
  request,
  catalog,
  close,
}: Props) {
  const t = labels[language as keyof typeof labels] ?? labels.en;
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    container.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const [source] = useState(() => ({ request, catalog }));
  const [attempt, reload] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [services, setServices] = useState<TrafficService[]>([]);
  const [draft, setDraft] = useState<Rules>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    setSnapshot(null);
    setDraft(undefined);
    void Promise.all([source.request(), source.catalog()])
      .then(([raw, list]) => {
        if (!active) return;
        const data = parse(raw, list);
        setServices(list);
        setSnapshot(data);
        setDraft(data?.rules);
      })
      .catch(() => {
        if (active) setError(t.error_9);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [source, attempt, t]);
  async function save() {
    if (!snapshot || !draft || busy) return;
    setBusy(true);
    setError("");
    try {
      const change = { revision: snapshot.revision, rules: draft };
      parse({ ...snapshot, ...change }, services);
      const data = parse(await source.request(change), services);
      if (!data) throw Error("MISSING_PREFERENCES");
      setSnapshot(data);
      setDraft(data.rules);
    } catch {
      setError(t.traffic_save_failed);
    } finally {
      setBusy(false);
    }
  }
  const mode = draft?.mode ?? "all";
  const selected = mode === "all" ? [] : (draft?.[mode] ?? []);
  const enabled = draft?.methods.length
    ? draft.methods
    : (snapshot?.available ?? []);
  return (
    <section ref={container} className="device-editor">
      <div className="device-tools">
        <button onClick={close}>← {t.back}</button>
        <button disabled={busy} onClick={() => reload(attempt + 1)}>
          ↻ {t.ui_refresh}
        </button>
      </div>
      <h2>{name}</h2>
      {error && <p role="alert">{error}</p>}
      {!snapshot && !error && (
        <p role="status">{busy ? t.traffic_loading : t.remote_none}</p>
      )}
      {snapshot && draft && (
        <>
          <p role="status">
            {snapshot.pending ? t.remote_wait : t.remote_applied}
          </p>
          <fieldset disabled={busy}>
            <div className="device-modes">
              {(["all", "include", "exclude"] as const).map((item) => (
                <button
                  key={item}
                  aria-pressed={mode === item}
                  onClick={() => setDraft({ ...draft, mode: item })}
                >
                  {t[("traffic_" + item + "_short") as keyof typeof t]}
                </button>
              ))}
            </div>
            <p>{t[("remote_" + mode) as keyof typeof t]}</p>
            {mode !== "all" && (
              <>
                <strong>
                  {t.remote_selected} ({selected.length})
                </strong>
                <p>
                  {services
                    .filter((s) => selected.includes(s.id))
                    .map((s) => s.name)
                    .join(", ") || "—"}
                </p>
                <div className="device-options" aria-label={t.traffic_services}>
                  {services.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(s.id)}
                        onChange={() =>
                          setDraft({ ...draft, [mode]: toggle(selected, s.id) })
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
              </>
            )}
            <label>
              <input
                type="checkbox"
                checked={draft.automatic}
                onChange={() =>
                  setDraft({ ...draft, automatic: !draft.automatic })
                }
              />
              {t.automatic_route}
            </label>
            {draft.automatic && <p>{t.remote_direct}</p>}
            <details>
              <summary>
                {t.connection_methods} ({enabled.length})
              </summary>
              <div className="device-options">
                {snapshot.available.map((id) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={enabled.includes(id)}
                      disabled={enabled.length === 1 && enabled.includes(id)}
                      onChange={() =>
                        setDraft({ ...draft, methods: toggle(enabled, id) })
                      }
                    />
                    {methods.find((item) => item.id === id)?.name ??
                      (id === "https_proxy" ? "HTTPS proxy" : id)}
                  </label>
                ))}
              </div>
            </details>
            <p>{t.remote_info}</p>
            <button
              className="device-save"
              disabled={
                JSON.stringify(draft) === JSON.stringify(snapshot.rules)
              }
              onClick={() => void save()}
            >
              {t.traffic_save}
            </button>
          </fieldset>
        </>
      )}
    </section>
  );
}
