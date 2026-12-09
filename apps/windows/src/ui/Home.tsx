import { t, useLanguage } from "../i18n";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ApiError, type MeResponse } from "../api/client";
import { useApplication } from "../state/application";
import {
  readLocationSelection,
  saveLocationSelection,
  type VpnLocationSelection,
} from "../vpn/selection";
import { ConnectionLocationSelector } from "./ConnectionLocationSelector";
import { CurrentLocation } from "./CurrentLocation";
import { ConnectionInfo } from "./ConnectionInfo";
import { TrafficRouting } from "./TrafficRouting";
import { VpnConnectionError, type VpnConnectionState } from "../vpn/connection";
import { attemptMessage } from "../vpn/attempt";
import { FreeTimeBalance, freeQuotaExhausted } from "./FreeTimeBalance";
import { readWithNetworkGrace } from "../api/readWithNetworkGrace";
import { ProductText } from "./ProductText";
import { Link, useNavigate } from "react-router-dom";

type ProfileState =
  | { phase: "loading" }
  | { phase: "ready" }
  | { phase: "error"; message: string };

export function Home() {
  useLanguage();
  const navigate = useNavigate();
  const [resetting, setResetting] = useState(false);
  const { api, session, vpnConnection } = useApplication();
  const activeSession = useSyncExternalStore(
    session.subscribe,
    session.current,
    session.current,
  );
  const profileToken = activeSession?.accessToken;
  const [profileState, setProfileState] = useState<ProfileState>(() =>
    activeSession?.profile ? { phase: "ready" } : { phase: "loading" },
  );
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [locationSelection, setLocationSelection] =
    useState<VpnLocationSelection>(() =>
      readLocationSelection(activeSession?.userId ?? ""),
    );
  const [, setLocationConnectable] = useState(false);
  const connectionState = useSyncExternalStore(
    vpnConnection.subscribe,
    vpnConnection.current,
    vpnConnection.current,
  );
  const [connectionErrorMessage, setConnectionErrorMessage] =
    useState<ReactNode>(null);
  const networkChanging =
    [
      "RECONCILING",
      "CONNECTING",
      "TUNNEL_ESTABLISHED",
      "VERIFYING_INTERNET",
      "DISCONNECTING",
    ].includes(connectionState.phase) ||
    (connectionState.phase === "FAILED" &&
      connectionState.cleanupPending === true);

  useEffect(() => {
    const timer = setInterval(
      () => setProfileAttempt((value) => value + 1),
      30_000,
    );
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (activeSession === null) return;
    void vpnConnection.reconcile(activeSession.accessToken);
  }, [activeSession, vpnConnection]);

  useEffect(() => {
    if (profileToken === undefined || networkChanging) return;
    const controller = new AbortController();
    setRefreshing(true);
    setProfileState({
      phase: session.current()?.profile ? "ready" : "loading",
    });
    void readWithNetworkGrace(
      () => api.me(profileToken, controller.signal),
      controller.signal,
    )
      .then((profile) => {
        if (controller.signal.aborted) return;
        session.updateProfile(profileToken, profile);
        setProfileState({ phase: "ready" });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isInvalidSession(error)) {
          void session.clear().catch(() => {
            setProfileState({
              phase: "error",
              message: "Не удалось очистить защищённую сессию.",
            });
          });
          return;
        }
        setProfileState({ phase: "error", message: profileError(error) });
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [profileToken, api, profileAttempt, refreshKey, session, networkChanging]);

  if (activeSession === null) return null;
  const profile = activeSession.profile;
  const accessToken = activeSession.accessToken;

  async function connect() {
    if (
      connectionState.phase === "CONNECTED" ||
      connectionState.phase === "CONNECTING" ||
      connectionState.phase === "TUNNEL_ESTABLISHED" ||
      connectionState.phase === "VERIFYING_INTERNET" ||
      connectionState.phase === "RECONCILING"
    ) {
      return;
    }
    setConnectionErrorMessage(null);
    if (profile && freeQuotaExhausted(profile)) {
      navigate("/settings/subscription", {
        state: { freeQuotaExhausted: true },
      });
      return;
    }
    try {
      await vpnConnection.connect(
        accessToken,
        activeSession?.plan === "DEMO" ? { mode: "AUTO" } : locationSelection,
      );
      const result = vpnConnection.current();
      if (
        activeSession?.plan === "FREE" &&
        result.phase === "FAILED" &&
        ["FREE_QUOTA_EXHAUSTED", "FREE_DAILY_LIMIT_REACHED"].includes(
          result.failure_code ?? "",
        )
      )
        navigate("/settings/subscription", {
          state: { freeQuotaExhausted: true },
        });
    } catch (error) {
      setConnectionErrorMessage(<ConnectionErrorMessage error={error} />);
    }
  }

  async function disconnect() {
    setConnectionErrorMessage(null);
    try {
      await vpnConnection.disconnect(accessToken);
    } catch (error) {
      setConnectionErrorMessage(<ConnectionErrorMessage error={error} />);
    }
  }

  async function resetConnection() {
    if (resetting || !vpnConnection.resetMethods) return;
    setResetting(true);
    setConnectionErrorMessage(null);
    try {
      await vpnConnection.resetMethods(
        accessToken,
        activeSession?.plan === "DEMO" ? { mode: "AUTO" } : locationSelection,
      );
    } catch (error) {
      setConnectionErrorMessage(<ConnectionErrorMessage error={error} />);
    } finally {
      setResetting(false);
    }
  }

  return (
    <section className="account-home" aria-labelledby="home-title">
      <p className="eyebrow">{t("Главная")}</p>
      <div className="home-heading">
        <h1 id="home-title" className="product-name">
          PrettyLisaVPN
        </h1>
        <button
          type="button"
          className="location-refresh home-refresh"
          disabled={refreshing || networkChanging}
          aria-label={t("Обновить главную")}
          aria-busy={refreshing}
          onClick={() => setRefreshKey((value) => value + 1)}
        >
          <span
            aria-hidden="true"
            className={refreshing ? "refresh-spinning" : undefined}
          >
            ↻
          </span>
        </button>
      </div>

      {profileState.phase === "loading" && !networkChanging ? (
        <p role="status">{t("загружаем данные аккаунта…")}</p>
      ) : null}
      {profileState.phase === "error" && !networkChanging && !refreshing ? (
        <div className="account-error" role="alert">
          <p>{t(profileState.message)}</p>
          <button
            type="button"
            onClick={() => setProfileAttempt((value) => value + 1)}
          >
            {t("повторить")}
          </button>
        </div>
      ) : null}
      {profile ? <AccountSummary profile={profile} /> : null}
      {profile ? <FreeTimeBalance profile={profile} /> : null}

      <div className="home-workspace">
        <div className="home-connect-panel">
          <ConnectionLocationSelector
            refreshKey={refreshKey}
            allowUnavailable
            selection={
              activeSession.plan === "DEMO"
                ? { mode: "AUTO" }
                : locationSelection
            }
            onSelectionChange={(selection) => {
              setLocationSelection(selection);
              saveLocationSelection(activeSession.userId, selection);
            }}
            onConnectabilityChange={setLocationConnectable}
            disabled={
              canDisconnect(connectionState) ||
              [
                "CONNECTING",
                "RECONCILING",
                "TUNNEL_ESTABLISHED",
                "VERIFYING_INTERNET",
                "DISCONNECTING",
              ].includes(connectionState.phase)
            }
          />
          <div className="connection-card">
            <button
              type="button"
              disabled={
                connectionState.phase === "DISCONNECTING" ||
                (connectionState.phase === "FAILED" &&
                  connectionState.cleanupPending)
              }
              onClick={() =>
                void (canDisconnect(connectionState) ? disconnect() : connect())
              }
            >
              {t(
                connectionState.phase === "FAILED" &&
                  connectionState.cleanupPending
                  ? "Завершаем отключение…"
                  : connectionState.phase === "DISCONNECTING"
                    ? "Отключение…"
                    : connectionState.phase === "FAILED" &&
                        connectionState.failure_code === "CLEANUP_FAILED"
                      ? "Завершить отключение"
                      : connectionState.phase === "CONNECTING"
                        ? "Отменить"
                        : canDisconnect(connectionState)
                          ? "Отключить"
                          : "Подключить",
              )}
            </button>
            <h2 className="connection-status" aria-live="polite">
              {t(connectionHeading(connectionState))}
            </h2>
            {connectionState.phase === "CONNECTING" &&
            connectionState.attempt ? (
              <p className="connection-attempt" role="status">
                {t(
                  attemptMessage({
                    ...connectionState.attempt,
                    method: t(connectionState.attempt.method),
                    previousMethod: connectionState.attempt.previousMethod
                      ? t(connectionState.attempt.previousMethod)
                      : null,
                  }),
                )}
              </p>
            ) : null}
            {connectionState.phase === "CONNECTED" ? (
              <ConnectionInfo
                key={connectionState.session.sessionId}
                sessionId={connectionState.session.sessionId}
                onReset={
                  vpnConnection.resetMethods
                    ? () => void resetConnection()
                    : undefined
                }
                resetting={resetting}
              />
            ) : null}
            {connectionState.phase === "CONNECTING" ? (
              <p
                className="field-help connection-duration-hint"
                data-testid="connection-duration-hint"
              >
                {t("Подбираем рабочий способ подключения…")}
              </p>
            ) : null}
            {connectionErrorMessage !== null ||
            ["UNAVAILABLE", "FAILED", "DEGRADED"].includes(
              connectionState.phase,
            ) ? (
              <p className="connection-error" role="alert">
                <ProductText
                  text={t(
                    connectionErrorMessage ??
                      connectionUnavailableMessage(connectionState),
                  )}
                />
              </p>
            ) : null}
            {connectionState.phase === "DISCONNECTED" &&
            connectionState.backend === "UNAVAILABLE" ? (
              <p className="connection-error" role="status">
                {t(
                  "VPN на компьютере остановлен. Сервер завершит сессию после восстановления связи.",
                )}
              </p>
            ) : null}
          </div>
          <CurrentLocation
            connection={connectionState}
            refreshKey={refreshKey}
          />
        </div>
        <TrafficRouting refreshKey={refreshKey} />
      </div>
    </section>
  );
}

function AccountSummary({ profile }: { readonly profile: MeResponse }) {
  useLanguage();
  return (
    <div className="account-summary">
      <div>
        <span>{t("аккаунт")}</span>
        <strong title={profile.email ?? undefined}>
          {profile.email ?? t("гость на этом устройстве")}
        </strong>
      </div>
      <div>
        <span>{t("план")}</span>
        <strong className="plan-name">
          {profile.plan}
          {t(
            profile.plan === "PREMIUM"
              ? " ⭐"
              : profile.plan === "PLATINUM"
                ? " 💎"
                : profile.plan === "DEMO"
                  ? " ⏳"
                  : " 🕊️",
          )}
        </strong>
        {profile.plan === "FREE" || profile.plan === "DEMO" ? (
          <Link className="account-upgrade" to="/settings/subscription">
            {t("улучшить")}
          </Link>
        ) : null}
      </div>
      <div>
        <span>{t("активные устройства")}</span>
        <strong>
          {t(
            `${profile.active_device_count} из ${profile.plan === "DEMO" ? 1 : 5}`,
          )}
        </strong>
      </div>
    </div>
  );
}

function isInvalidSession(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === "AUTH_INVALID" || error.code === "AUTH_FORBIDDEN")
  );
}

function profileError(error: unknown) {
  if (
    error instanceof ApiError &&
    (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT")
  ) {
    return "Не удалось подключиться. Проверьте сеть и попробуйте снова.";
  }
  return "Не удалось загрузить данные аккаунта. Попробуйте позже.";
}

function connectionError(error: unknown) {
  if (error instanceof VpnConnectionError) {
    if (error.code === "COUNTRY_UNAVAILABLE") {
      return "Выбранная страна сейчас недоступна. Обновите список локаций.";
    }
    if (error.code === "VPN_UNAVAILABLE") {
      return "Сейчас нет доступного VPN-соединения. Попробуйте позже.";
    }
    if (error.code === "LOCAL_TUNNEL_FAILED") {
      return "Не удалось запустить VPN на этом компьютере. Подключение отменено.";
    }
    if (error.code === "VPN_TRAFFIC_INTERCEPTED") {
      return (
        <>
          {t("Другой VPN или сетевой фильтр не пропускает интернет через")}
          {t(" ")}
          <span className="product-name">PrettyLisaVPN</span>
          {t(". Отключите другой VPN и повторите подключение.")}
        </>
      );
    }
    if (error.code === "LOCAL_TUNNEL_STOP_FAILED") {
      return "Не удалось подтвердить остановку VPN на этом компьютере. Повторите отключение.";
    }
  }
  return "Не удалось установить VPN-соединение. Попробуйте снова.";
}

function unavailableMessage(
  reason: "BACKEND_UNAVAILABLE" | "TUNNEL_UNAVAILABLE" | "CONNECTION_FAILED",
) {
  if (reason === "BACKEND_UNAVAILABLE")
    return "VPN-туннель и серверная сессия не могут быть сверены: backend недоступен.";
  if (reason === "TUNNEL_UNAVAILABLE")
    return "Локальный VPN-туннель недоступен. Состояние Connected снято.";
  return "Не удалось установить VPN-соединение. Попробуйте снова.";
}

function connectionUnavailableMessage(state: VpnConnectionState) {
  if (state.phase === "FAILED" && state.failure_code === "VPN_SETUP_TIMEOUT")
    return "Не удалось установить VPN-соединение. Попробуйте снова.";
  if (state.phase === "FAILED" && state.failure_code === "CLEANUP_FAILED")
    return "Не удалось завершить предыдущую попытку. Нажмите «Завершить отключение», затем подключитесь снова.";
  if (
    state.phase === "FAILED" &&
    state.failure_code === "VPN_SERVICE_UNAVAILABLE"
  )
    return "Служба VPN недоступна. Запустите установщик PrettyLisaVPN повторно.";
  if (state.phase === "FAILED" && state.failure_code === "VPN_CONFLICT")
    return "Уже работает другой VPN. Отключите его перед подключением PrettyLisaVPN.";
  if (
    state.phase === "FAILED" &&
    (state.exhausted || state.failure_code === "METHODS_EXHAUSTED")
  )
    return "Не удалось подключиться выбранными способами. Попробуйте другую локацию или измените способы подключения.";
  if (state.phase === "FAILED" || state.phase === "DEGRADED")
    return `Доступ в Интернет через VPN не подтверждён (${state.failure_code ?? "UNKNOWN"}).`;
  return state.phase === "UNAVAILABLE" ? unavailableMessage(state.reason) : "";
}

function canDisconnect(state: VpnConnectionState) {
  return (
    state.phase === "CONNECTED" ||
    state.phase === "CONNECTING" ||
    state.phase === "DEGRADED" ||
    (state.phase === "FAILED" &&
      (state.failure_code === "CLEANUP_FAILED" ||
        state.tunnel !== "DOWN" ||
        state.backend !== "NONE")) ||
    (state.phase === "UNAVAILABLE" && state.tunnel !== "DOWN") ||
    (state.phase === "UNAVAILABLE" && state.backend === "ACTIVE")
  );
}

function connectionHeading(state: VpnConnectionState) {
  if (state.phase === "CONNECTED") return "Подключено";
  if (state.phase === "TUNNEL_ESTABLISHED") return "Туннель установлен";
  if (state.phase === "VERIFYING_INTERNET") return "Проверяем интернет…";
  if (state.phase === "DEGRADED") return "Соединение нестабильно";
  if (state.phase === "FAILED")
    return state.failure_code === "CLEANUP_FAILED"
      ? "Нужно завершить отключение"
      : "Не удалось подключиться";
  if (state.phase === "CONNECTING" || state.phase === "RECONCILING")
    return "Подключение…";
  if (state.phase === "DISCONNECTING" && state.tunnel === "UP")
    return "Отключение…";
  if (state.tunnel === "DOWN") return "Не подключено";
  return "Состояние соединения недоступно";
}

function ConnectionErrorMessage({ error }: { readonly error: unknown }) {
  useLanguage();
  return <>{t(connectionError(error))}</>;
}
