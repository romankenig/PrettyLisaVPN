import { offerCurrency } from "./checkout";
import { AccountMessages } from "./AccountMessages";
import { NetworkLocation, useNetworkLocations } from "./NetworkLocation";
import { ConnectionSetup } from "./ConnectionSetup";
import { RemoteEditor } from "../../../packages/client-routing/RemoteEditor";
import { methods, allMethods } from "./methods";
import { displayVersion } from "./version";
import { remainingSeconds } from "./quota";
import catalog from "./faq.json";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { NavigationIcon } from "./NavigationIcon";
import { CountryPicker } from "./CountryPicker";
import { PlanName } from "./PlanName";
import { SupportForm } from "./SupportForm";
import { Modal } from "./Modal";
import { TrafficSettings } from "./TrafficSettings";
import type { Device, Snapshot } from "./model";
import type { Billing, Money } from "./billing";
import "./style.css";

import {
  labels,
  languageCode,
  translate,
  publicUrl,
  legalKeys,
  type Language,
  type Label,
} from "./i18n";
import { LanguagePicker } from "./LanguagePicker";
type Page =
  | "home"
  | "settings"
  | "about"
  | "devices"
  | "subscription"
  | "support"
  | "advanced";

async function send<T>(
  type: string,
  fields: Record<string, unknown> = {},
): Promise<T> {
  const result = await chrome.runtime.sendMessage({ type, ...fields });
  if (!result?.ok) throw new Error(result?.code ?? "REQUEST_FAILED");
  return result.value as T;
}
function App() {
  const [language, setLanguage] = useState<Language>("ru"),
    [page, setPage] = useState<Page>("home");
  const [state, setState] = useState<Snapshot | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [draftEmail, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [country, setCountry] = useState("AUTO");
  const otp = Boolean(state?.otpEmail);
  const email = state?.otpEmail ?? draftEmail;
  const [editing, setEditing] = useState<{ device: Device; owner: string }>();
  const limited = state?.deviceLimitReached === true;
  const canEdit =
    !limited && state?.account?.plan !== "DEMO" && state?.messageSession;
  const editor =
    page === "devices" && editing && editing.owner === canEdit ? editing : null;
  const [devices, setDevices] = useState<Device[]>([]),
    [billing, setBilling] = useState<Billing | null>(null);
  const cards =
    billing?.cards?.filter(
      (card) => card.currency === offerCurrency(language),
    ) ?? [];
  const startIntent = useRef(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const checkComponent = useCallback(async () => {
    const next = await send<Snapshot>("checkComponent");
    setState(next);
    if (next.nativeAvailable) setError(null);
  }, []);
  const resendSeconds = Math.max(
    0,
    Math.ceil(((state?.otpResendAt ?? 0) - now) / 1000),
  );
  const t = (key: Label) => translate(key, language);

  useEffect(() => {
    document.querySelector("main")?.scrollTo(0, 0);
  }, [page, state?.signedIn]);
  const refresh = useCallback(async () => {
    const next = await send<Snapshot>("snapshot");
    if (next.phase !== "DISCONNECTED" || next.error)
      startIntent.current = false;
    setState(
      startIntent.current
        ? { ...next, phase: "CONNECTING", error: null }
        : next,
    );
  }, []);
  useEffect(() => {
    void chrome.tabs.getCurrent().then((tab) => {
      document.body.classList.toggle("in-tab", Boolean(tab));
    });
    void chrome.storage.local
      .get("language")
      .then((v) => setLanguage(languageCode(v.language)));
    void refresh().catch(() => setError("REQUEST_FAILED"));
    void send("refresh")
      .then(refresh)
      .catch(() => undefined);
    const timer = setInterval(() => {
      void refresh().catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (page !== "subscription" || !state?.signedIn) return;
    const update = () => {
      void send<Billing>("billing")
        .then(setBilling)
        .catch(() => undefined);
    };
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, [page, state?.signedIn]);
  const action = async (task: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await task();
      await refresh();
    } catch (e) {
      if (!(e instanceof Error && e.message === "OPERATION_CANCELLED"))
        setError(e instanceof Error ? e.message : "REQUEST_FAILED");
    } finally {
      setBusy(false);
    }
  };
  const navigate = (next: Page) => {
    if (limited && !["home", "settings", "devices"].includes(next)) return;
    if (
      state?.account?.plan === "DEMO" &&
      (next === "subscription" || next === "support")
    ) {
      register();
      return;
    }
    setEditing(undefined);
    setPage(next);
    setError(null);
    if (next === "devices")
      void action(async () => {
        setDevices([]);
        setDevices(await send<Device[]>("devices"));
      });
    if (next === "subscription") {
      setBilling(null);
      void action(async () => setBilling(await send<Billing>("billing")));
    }
  };
  const date = (value: string | null) =>
    value ? new Date(value).toLocaleString(language) : "—";
  const demo = state?.account?.plan === "DEMO";
  const register = () =>
    void action(async () => {
      await send("logout");
      setPage("home");
      setEmail("");
      setCode("");
      setCountry("AUTO");
    });
  const connected = state?.phase === "CONNECTED";
  useEffect(() => {
    if (!connected || page !== "home") setConfirmReset(false);
  }, [connected, page]);
  const locations = useNetworkLocations(state?.phase, state?.ip);
  const active =
    state && ["CONNECTED", "CONNECTING", "VERIFYING"].includes(state.phase);
  const seconds = remainingSeconds(state, now);
  const selectedMethods = state?.selectedMethods ?? allMethods;
  const availableMethods = methods.filter(
    (method) => state?.nativeAvailable || method.id === "https_proxy",
  );
  const saveMethods = (selection: typeof allMethods) =>
    void action(() => send("selectMethods", { methods: selection }));
  const mainTab =
    page === "devices" || page === "subscription" || page === "advanced"
      ? "settings"
      : page === "support"
        ? "about"
        : page;
  const shownError = error ?? (page === "home" ? state?.error : null);
  const working =
    busy ||
    supportBusy ||
    !state ||
    ["CONNECTING", "VERIFYING", "DISCONNECTING"].includes(state.phase);
  return (
    <div className="shell">
      {state?.signedIn &&
        state.messageSession &&
        state.account &&
        !limited &&
        state.account.plan !== "DEMO" && (
          <AccountMessages
            key={state.messageSession}
            session={state.messageSession}
            language={language}
            navigate={(type) =>
              navigate(
                (
                  {
                    OPEN_SETTINGS: "settings",
                    OPEN_ABOUT: "about",
                    OPEN_SUBSCRIPTION: "subscription",
                  } as const
                )[type],
              )
            }
          />
        )}
      <aside>
        <nav aria-label={t("navigation")}>
          {(["home", "settings", "about"] as const).map((tab) => (
            <button
              key={tab}
              disabled={
                !state?.signedIn || busy || (limited && tab === "about")
              }
              title={t(tab)}
              aria-label={t(tab)}
              aria-current={mainTab === tab ? "page" : undefined}
              onClick={() => navigate(tab)}
            >
              <NavigationIcon name={tab} />
            </button>
          ))}
        </nav>
        <div className="side-bottom">
          <LanguagePicker
            language={language}
            onChange={(next) => {
              setLanguage(next);
              void chrome.storage.local.set({ language: next });
            }}
          />
          <span>
            frontend
            <br />
            <b>{chrome.runtime.getManifest().version}</b>
          </span>
          <span>
            backend
            <br />
            <b title={state?.backend ?? ""}>
              {displayVersion(state?.backend) ?? t("unavailable")}
            </b>
          </span>
        </div>
      </aside>
      <main>
        {working && (
          <div className="global-activity" role="status" aria-live="polite">
            <span className="loading-spinner" aria-hidden="true" />
            {t("working")}
          </div>
        )}
        <header>
          {demo && (
            <button
              className="header-back"
              aria-label={t("backLogin")}
              title={t("backLogin")}
              disabled={busy}
              onClick={register}
            >
              ←
            </button>
          )}
          <img src="logo.svg" alt="PrettyLisaVPN" />
          <span>chrome extension</span>
        </header>
        {shownError &&
          shownError !== "VPN_CLEANUP_PENDING" &&
          state?.nativeAvailable && (
            <div className="error" role="alert">
              {t(shownError in labels ? (shownError as Label) : "genericError")}
              <small>{shownError}</small>
            </div>
          )}
        {limited && (
          <section className="error device-limit" role="alert">
            <strong>{t("deviceLimit")}</strong>
            <p>{t("deviceLimitHelp")}</p>
            {page !== "devices" && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => navigate("devices")}
              >
                {t("manageDevices")}
              </button>
            )}
          </section>
        )}
        {!state ? (
          <p className="white" role="status">
            …
          </p>
        ) : !state.nativeAvailable ? (
          <ConnectionSetup
            language={language}
            check={checkComponent}
            disconnect={
              state.phase !== "DISCONNECTED" || state.cleanupPending
                ? () => void action(() => send("disconnect"))
                : undefined
            }
          />
        ) : !state.signedIn ? (
          <section className="card">
            <h1>{t("login")}</h1>
            <p>{t("loginDetail")}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action(async () => {
                  if (otp) {
                    await send("login", { email, code });
                    setPage("home");
                    setCode("");
                  } else {
                    await send("requestOtp", { email });
                  }
                });
              }}
            >
              <label>
                {t("email")}
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  maxLength={254}
                  readOnly={otp}
                  required
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              {otp && (
                <label>
                  {t("otp")}
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
              )}
              <button
                className="primary"
                disabled={busy || (!otp && resendSeconds > 0)}
              >
                {t(otp ? "enter" : "sendCode")}
              </button>
              {otp && (
                <div className="otp-actions">
                  <button
                    type="button"
                    className="text"
                    disabled={busy || resendSeconds > 0}
                    onClick={() =>
                      void action(async () => {
                        await send("requestOtp", { email });
                        setCode("");
                      })
                    }
                  >
                    {t("resendCode")}
                    {resendSeconds > 0
                      ? ` (${resendSeconds} ${t("secondsShort")})`
                      : ""}
                  </button>
                  <button
                    type="button"
                    className="text"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        await send("resetOtp");
                        setEmail("");
                        setCode("");
                      })
                    }
                  >
                    {t("otherEmail")}
                  </button>
                </div>
              )}
              {!otp && resendSeconds > 0 && (
                <p role="status">
                  {t("resendCode")} ({resendSeconds} {t("secondsShort")})
                </p>
              )}
            </form>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await send("demo");
                  setPage("home");
                  setCountry("AUTO");
                  setCode("");
                })
              }
            >
              {t("demo")}
            </button>
            <p className="muted">{t("demoDetail")}</p>
            <PublicLinks language={language} />
          </section>
        ) : (
          <>
            {!editor && !["home", "settings", "about"].includes(page) && (
              <button
                className="back"
                onClick={() => navigate(mainTab)}
                disabled={busy}
              >
                ← {t("back")}
              </button>
            )}
            {page === "home" && (
              <>
                <section className="card account">
                  <label>{t("account")}</label>
                  <strong className="email">
                    {demo ? t("guest") : (state.account?.email ?? "…")}
                  </strong>
                  {demo && (
                    <button className="text" disabled={busy} onClick={register}>
                      {t("register")}
                    </button>
                  )}
                  <div className="columns">
                    <div>
                      <label>{t("plan")}</label>
                      <strong>
                        {state.account ? (
                          <PlanName plan={state.account.plan} />
                        ) : (
                          "…"
                        )}
                      </strong>
                      {state.account?.plan === "FREE" && (
                        <button
                          className="text"
                          disabled={limited}
                          onClick={() => navigate("subscription")}
                        >
                          {t("upgrade")}
                        </button>
                      )}
                    </div>
                    <div>
                      <label>{t("activeDevices")}</label>
                      <strong>
                        {state.account?.active_device_count ?? "…"} /{" "}
                        {demo ? 1 : 5}
                      </strong>
                      {limited && (
                        <button
                          className="text"
                          disabled={busy}
                          onClick={() => navigate("devices")}
                        >
                          {t("manageDevices")}
                        </button>
                      )}
                    </div>
                  </div>
                  {typeof seconds === "number" && (
                    <div className="balance">
                      <span>{t("remaining")}</span>
                      <b>
                        {Math.floor(seconds / 60)}:
                        {String(seconds % 60).padStart(2, "0")}
                      </b>
                    </div>
                  )}
                </section>
                <section
                  className={`card ${limited ? "feature-disabled" : ""}`}
                >
                  <h2>{t("destination")}</h2>
                  <CountryPicker
                    value={demo ? "AUTO" : country}
                    countries={state.countries}
                    language={language}
                    disabled={!!active || busy || demo || limited}
                    onChange={setCountry}
                  />
                  {demo && (
                    <button className="text" disabled={busy} onClick={register}>
                      {t("locationRegistration")}
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={
                      limited ||
                      (!active && demo && seconds === 0) ||
                      (!active && busy) ||
                      state.phase === "DISCONNECTING" ||
                      state.cleanupPending
                    }
                    onClick={() => {
                      const type = active ? "disconnect" : "connect";
                      startIntent.current = type === "connect";
                      setError(null);
                      setState({
                        ...state,
                        phase:
                          type === "connect" ? "CONNECTING" : "DISCONNECTING",
                        error: null,
                      });
                      void send(type, { country: demo ? "AUTO" : country })
                        .then(refresh)
                        .catch((error) => {
                          startIntent.current = false;
                          setError(
                            error instanceof Error
                              ? error.message
                              : "REQUEST_FAILED",
                          );
                          void refresh();
                        });
                    }}
                  >
                    {t(active ? "disconnect" : "connect")}
                  </button>
                  {!connected && (
                    <p className="first-connection-hint">
                      {t("firstConnectionHint")}
                    </p>
                  )}
                  <h2
                    className="status product-name"
                    role="status"
                    aria-live="polite"
                  >
                    {["CONNECTING", "VERIFYING", "DISCONNECTING"].includes(
                      state.phase,
                    ) && (
                      <span className="loading-spinner" aria-hidden="true" />
                    )}
                    {["CONNECTING", "VERIFYING", "FAILED"].includes(
                      state.phase,
                    ) && state.attemptedMethods?.length
                      ? state.switchingMethod || state.phase === "FAILED"
                        ? t("methodFailed").replace(
                            "{method}",
                            methods.find(
                              (m) => m.id === state.attemptedMethods!.at(-1),
                            )!.name,
                          )
                        : state.attemptedMethods.length > 1
                          ? t("methodRetry")
                              .replace(
                                "{previous}",
                                methods.find(
                                  (m) =>
                                    m.id === state.attemptedMethods!.at(-2),
                                )!.name,
                              )
                              .replace(
                                "{method}",
                                methods.find(
                                  (m) =>
                                    m.id === state.attemptedMethods!.at(-1),
                                )!.name,
                              )
                          : t("methodTrying").replace(
                              "{method}",
                              methods.find(
                                (m) => m.id === state.attemptedMethods![0],
                              )!.name,
                            )
                      : t(state.phase)}
                  </h2>
                  {connected && (
                    <div className="active-method">
                      <span className="product-name">
                        {
                          methods.find((method) => method.id === state.method)
                            ?.name
                        }
                      </span>
                      <button
                        className="method-reset"
                        aria-label={t("resetMethods")}
                        title={t("resetMethods")}
                        disabled={busy}
                        onClick={() => setConfirmReset(true)}
                      >
                        ↻
                      </button>
                    </div>
                  )}
                  {confirmReset && (
                    <Modal
                      title={t("resetMethods")}
                      close={() => setConfirmReset(false)}
                    >
                      <p>{t("resetMethodsHelp")}</p>
                      <div className="dialog-actions">
                        <button
                          className="primary"
                          onClick={() => {
                            setConfirmReset(false);
                            void action(() =>
                              send("resetMethods", {
                                country: demo ? "AUTO" : country,
                              }),
                            );
                          }}
                        >
                          {t("resetAndConnect")}
                        </button>
                        <button onClick={() => setConfirmReset(false)}>
                          {t("trafficClose")}
                        </button>
                      </div>
                    </Modal>
                  )}
                  {connected && (
                    <NetworkLocation
                      value={
                        state.traffic?.mode !== "include"
                          ? locations.vpn
                          : locations.direct
                      }
                      loading={locations.loading}
                      language={language}
                    />
                  )}
                </section>
                <TrafficSettings
                  value={state.traffic}
                  location={
                    connected && state.traffic?.mode !== "all" ? (
                      <NetworkLocation
                        value={
                          state.traffic?.mode === "exclude"
                            ? locations.direct
                            : locations.vpn
                        }
                        loading={locations.loading}
                        language={language}
                      />
                    ) : null
                  }
                  language={language}
                  disabled={busy || Boolean(active)}
                  demo={demo}
                  catalog={() => send("trafficCatalog")}
                  save={async (traffic) => {
                    await send("saveTraffic", { traffic });
                    await refresh();
                  }}
                />
              </>
            )}
            {page === "settings" && (
              <>
                <h1 className="white">{t("settings")}</h1>
                {(
                  [
                    ["subscription", "subscriptionDetail"],
                    ["devices", "devicesDetail"],
                    ["advanced", "connectionMethods"],
                  ] as const
                ).map(([next, detail]) => (
                  <button
                    className="setting card"
                    key={next}
                    disabled={busy || (limited && next !== "devices")}
                    onClick={() => navigate(next)}
                  >
                    <NavigationIcon
                      name={next === "advanced" ? "settings" : next}
                    />
                    <span>
                      <strong>{t(next)}</strong>
                      <small>{t(detail)}</small>
                    </span>
                    <span>→</span>
                  </button>
                ))}
                <button
                  className="setting danger"
                  onClick={() => {
                    void action(() => send("logout"));
                  }}
                >
                  <NavigationIcon name="logout" />
                  <span>
                    <strong>{t("logout")}</strong>
                    <small>{t("logoutDetail")}</small>
                  </span>
                </button>
              </>
            )}
            {page === "advanced" && (
              <>
                <h1 className="white">{t("advanced")}</h1>

                <section className="card">
                  <h2>{t("connectionMethods")}</h2>
                  <label className="method-toggle">
                    <span>{t("automaticMethod")}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={state.automaticMethod !== false}
                      disabled={working}
                      onChange={(event) =>
                        void action(() =>
                          send("setAutomaticMethod", {
                            enabled: event.target.checked,
                          }),
                        )
                      }
                    />
                  </label>
                  <label className="connection-method">
                    <input
                      type="checkbox"
                      checked={availableMethods.every((method) =>
                        selectedMethods.includes(method.id),
                      )}
                      disabled={
                        working ||
                        state.automaticMethod === false ||
                        availableMethods.every((method) =>
                          selectedMethods.includes(method.id),
                        )
                      }
                      onChange={() =>
                        saveMethods(availableMethods.map((method) => method.id))
                      }
                    />
                    {t("allMethods")}
                  </label>
                  <div
                    className="method-grid"
                    role="group"
                    aria-label={t("connectionMethods")}
                  >
                    {[...methods]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((method) => (
                        <label
                          className="connection-method product-name"
                          key={method.id}
                        >
                          <input
                            type="checkbox"
                            checked={selectedMethods.includes(method.id)}
                            disabled={
                              working ||
                              (!state.nativeAvailable &&
                                method.id !== "https_proxy") ||
                              (selectedMethods.length === 1 &&
                                selectedMethods.includes(method.id))
                            }
                            onChange={() =>
                              saveMethods(
                                selectedMethods.includes(method.id)
                                  ? selectedMethods.filter(
                                      (id) => id !== method.id,
                                    )
                                  : [...selectedMethods, method.id],
                              )
                            }
                          />
                          {method.name}
                        </label>
                      ))}
                  </div>
                  {!state.nativeAvailable && (
                    <p className="notice product-name">
                      {t("bridgeInstallHint")}
                    </p>
                  )}
                  {state.automaticMethod !== false && (
                    <p className="muted">{t("methodSelectionHint")}</p>
                  )}
                </section>
              </>
            )}
            {page === "devices" &&
              (editor ? (
                <RemoteEditor
                  key={editor.owner + editor.device.id}
                  name={editor.device.device_name}
                  methods={methods}
                  language={language}
                  request={(change) =>
                    send("devicePreferences", {
                      id: editor.device.id,
                      session: editor.owner,
                      change,
                    })
                  }
                  catalog={() => send("trafficCatalog")}
                  close={() => setEditing(undefined)}
                />
              ) : (
                <>
                  <h1 className="white">{t("devices")}</h1>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => navigate("devices")}
                  >
                    {t("refresh")}
                  </button>
                  {devices.map((device) => (
                    <section className="card device-target" key={device.id}>
                      <h2>
                        {canEdit && device.status === "ACTIVE" ? (
                          <button
                            className="device-open"
                            disabled={busy}
                            onClick={() =>
                              setEditing({ device, owner: canEdit })
                            }
                          >
                            {device.device_name}
                          </button>
                        ) : (
                          device.device_name
                        )}
                      </h2>
                      {device.is_current && (
                        <span className="tag">{t("current")}</span>
                      )}
                      <p>
                        {device.status === "ACTIVE" ||
                        device.status === "REVOKED" ||
                        device.status === "PENDING"
                          ? t(device.status)
                          : device.status}
                      </p>
                      <label>id</label>
                      <code>{device.id}</code>
                      <label>{t("added")}</label>
                      <strong>{date(device.created_at)}</strong>
                      <label>{t("lastLogin")}</label>
                      <strong>{date(device.last_login_at)}</strong>
                      <button
                        className="primary"
                        disabled={busy || device.status === "REVOKED"}
                        onClick={() => {
                          if (confirm(t("revokeConfirm")))
                            void action(async () => {
                              await send("revokeDevice", { id: device.id });
                              setDevices([]);
                              if (!device.is_current)
                                setDevices(await send<Device[]>("devices"));
                            });
                        }}
                      >
                        {t("revoke")}
                      </button>
                    </section>
                  ))}
                </>
              ))}
            {page === "subscription" && (
              <>
                <h1 className="white">{t("subscription")}</h1>
                <section className="card">
                  {billing && (
                    <>
                      <label>{t("plan")}</label>
                      <h2>
                        <PlanName plan={billing.plan} />
                      </h2>
                      <label>{t("paidUntil")}</label>
                      <strong>{date(billing.paid_until)}</strong>
                      {billing.paid_until && (
                        <p>
                          {t("subscriptionDaysLeft")}:{" "}
                          {Math.max(
                            0,
                            Math.ceil(
                              (Date.parse(billing.paid_until) - Date.now()) /
                                86400000,
                            ),
                          )}
                        </p>
                      )}
                      {billing?.current_price &&
                        !billing.new_contract_required && (
                          <>
                            <label>{t("contractPrice")}</label>
                            <strong>
                              {priceLabel(billing.current_price, language)} /{" "}
                              {t("monthly")}
                            </strong>
                          </>
                        )}
                      {billing?.current_price &&
                        !billing.new_contract_required && (
                          <p>{t("fixedPrice")}</p>
                        )}
                      {billing?.plan === "PREMIUM" &&
                        billing.new_contract_required && (
                          <p>{t("resubscribe")}</p>
                        )}
                      {billing.method && (
                        <>
                          <label>{t("method")}</label>
                          <strong>
                            {billing?.methodKind === "SBP"
                              ? t("sbpAccount")
                              : (billing?.method ?? t("noMethod"))}
                          </strong>
                        </>
                      )}
                      {billing?.next_charge_at && billing.next_charge_price && (
                        <>
                          <label>{t("nextCharge")}</label>
                          <strong>
                            {date(billing.next_charge_at)} ·{" "}
                            {priceLabel(billing.next_charge_price, language)}
                          </strong>
                        </>
                      )}
                    </>
                  )}
                  {!billing && (
                    <div data-testid="billing-reference-prices">
                      <h2>
                        <PlanName plan="PREMIUM" />
                      </h2>
                      <p className="reference-price">
                        {language === "ru" ? (
                          <>
                            <s>499 ₽</s> <strong>399 ₽</strong>
                          </>
                        ) : (
                          <>
                            <s>$7</s> <strong>$5</strong>
                          </>
                        )}{" "}
                        / {t("monthly")}
                      </p>
                      <p>{t("referencePrices")}</p>
                    </div>
                  )}
                  {cards.map((card) => (
                    <button
                      key={card.id}
                      className="native-package"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await send("billingPortal", {
                            language,
                            card: card.id,
                          });
                        })
                      }
                    >
                      <span>
                        {card.recommended ? "★ " : ""}
                        {card.titles[language] ?? card.titles.en}
                      </span>
                      <strong>{priceLabel(card, language)}</strong>
                      <span>
                        {t(
                          billing?.plan === "PREMIUM"
                            ? "renewSubscription"
                            : "buySubscription",
                        )}
                      </span>
                    </button>
                  ))}
                  {!cards.length &&
                    (!billing?.current_price ||
                      billing.new_contract_required) &&
                    billing?.offers.map((offer) => (
                      <div key={offer.id}>
                        {!["PREMIUM", "PLATINUM"].includes(billing.plan) && (
                          <h2>
                            <PlanName plan="PREMIUM" />
                          </h2>
                        )}
                        <p>
                          {priceLabel(
                            offer.prices[offerCurrency(language)],
                            language,
                          )}{" "}
                          / {t("monthly")}
                        </p>
                      </div>
                    ))}

                  {!cards.length && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await send("billingPortal", { language });
                        })
                      }
                    >
                      {t(
                        billing?.plan === "PREMIUM" &&
                          !billing.new_contract_required
                          ? "renewSubscription"
                          : "buySubscription",
                      )}
                    </button>
                  )}
                  {billing?.canCancel && (
                    <button
                      className="danger subscription-cancel"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await send("billingPortal", {
                            language,
                            action: "cancel",
                          });
                        })
                      }
                    >
                      {t("cancelSubscription")}
                    </button>
                  )}
                  <a
                    className="subscription-link"
                    href="https://prettylisavpn.com/#pricing"
                    target="_blank"
                    rel="noreferrer"
                  >
                    prettylisavpn.com ↗
                  </a>
                </section>
              </>
            )}
            {page === "about" && (
              <>
                <h1 className="white">{t("about")}</h1>
                <section className="card">
                  <h2 className="faq-title">FAQ</h2>
                  {catalog[language].map((entry) => {
                    let linkIndex = 0;
                    return (
                      <details key={entry.id} className="faq-entry">
                        <summary>{entry.q}</summary>
                        {["premium", "protect", "split"].includes(entry.id) && (
                          <p className="notice">{t("chromeTrafficScope")}</p>
                        )}
                        {entry.a.split("\n\n").map((paragraph, index) => (
                          <p key={index}>
                            {paragraph
                              .split(/(\[[^\]]+\])/)
                              .map((part, partIndex) => {
                                if (!part.startsWith("[")) return part;
                                const target = entry.links[linkIndex++];
                                const label = part.slice(1, -1);
                                return target === "support" ? (
                                  <button
                                    className="faq-inline-link"
                                    key={partIndex}
                                    onClick={() => navigate("support")}
                                  >
                                    {label}
                                  </button>
                                ) : (
                                  <a
                                    key={partIndex}
                                    href={publicUrl(language, "payments")}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {label}
                                  </a>
                                );
                              })}
                          </p>
                        ))}
                      </details>
                    );
                  })}
                </section>
                <section className="card">
                  <h2>{t("support")}</h2>
                  <p className="muted">{t("supportDetail")}</p>
                  <button
                    className="primary"
                    onClick={() => navigate("support")}
                  >
                    {t("writeSupport")}
                  </button>
                </section>
                <section className="card">
                  <h2 className="product-name">Telegram</h2>
                  <p className="product-name">{t("telegramInvite")}</p>
                  <a
                    className="secondary telegram-cta"
                    href="https://t.me/prettylisavpn"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("telegramSubscribe")}
                  </a>
                </section>
                <section className="card">
                  <h2>{t("documents")}</h2>
                  <PublicLinks language={language} />
                </section>
                <p className="credit">inspired by love of my life, Lisa</p>
              </>
            )}
            {page === "support" && (
              <>
                <h1 className="white">{t("support")}</h1>
                <section className="card">
                  <SupportForm
                    key={state.account?.id}
                    email={state.account?.email ?? ""}
                    language={language}
                    send={send}
                    onError={setError}
                    onBusyChange={setSupportBusy}
                  />
                  <a href="mailto:help@prettylisavpn.com">
                    help@prettylisavpn.com
                  </a>
                </section>
              </>
            )}
          </>
        )}
        {limited && (
          <section className="card">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void action(() => send("logout"))}
            >
              {t("logout")}
            </button>
            <button
              className="text"
              disabled={busy}
              onClick={() => {
                if (confirm(t("forgetLocal")))
                  void action(() => send("forgetLocalSession"));
              }}
            >
              {t("forgetLocal")}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

function priceLabel(price: Money, language: Language): string {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: price.amount_minor % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(price.amount_minor / 100);
}

function PublicLinks({ language }: { language: Language }) {
  return (
    <div className="public-links">
      {legalKeys.map((key) => (
        <a
          key={key}
          href={publicUrl(language, key)}
          target="_blank"
          rel="noreferrer"
        >
          {translate(key === "privacy" ? "privacyPolicy" : key, language)}
        </a>
      ))}
      <a
        className="product-name"
        href={publicUrl(language)}
        target="_blank"
        rel="noreferrer"
      >
        {translate("website", language)} ↗
      </a>
    </div>
  );
}
