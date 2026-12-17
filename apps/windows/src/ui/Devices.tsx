import { RemoteEditor } from "../../../../packages/client-routing/RemoteEditor";
import { parseTrafficCatalog } from "../../../../packages/client-routing/traffic";
import { connectionMethods } from "../vpn/catalog";
import { createHttpTransport } from "../native/http";
import { t, useLanguage, getLanguage } from "../i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, type DeviceResponse } from "../api/client";
import { useApplication } from "../state/application";
import { ActionConfirmation } from "./ActionConfirmation";
import { useNavigate } from "react-router-dom";
import { deviceLimited } from "../auth/session";
import { readWithNetworkGrace } from "../api/readWithNetworkGrace";
import { revokeWithRetry } from "../api/revokeWithRetry";

type ListState =
  | { readonly phase: "loading" }
  | { readonly phase: "ready"; readonly devices: DeviceResponse[] }
  | { readonly phase: "error"; readonly message: string };

export function Devices() {
  useLanguage();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<{
    device: DeviceResponse;
    owner: string;
  }>();
  const { config, api, session, vpnConnection } = useApplication();
  const activeSession = useSyncExternalStore(
    session.subscribe,
    session.current,
    session.current,
  );
  const [listState, setListState] = useState<ListState>({ phase: "loading" });
  const [listAttempt, setListAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState<DeviceResponse | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const revokeInFlight = useRef(false);
  const revokeController = useRef<AbortController | null>(null);
  const accessToken = activeSession?.accessToken;
  const sessionId = activeSession?.sessionId;

  useEffect(() => () => revokeController.current?.abort(), [sessionId]);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    setListState({ phase: "loading" });
    void (async () => {
      if (deviceLimited(session.current())) {
        try {
          await api.activateDevice(accessToken, controller.signal);
        } catch (error) {
          if (!(error instanceof ApiError && error.code === "DEVICE_LIMIT"))
            throw error;
        }
        const profile = await api.me(accessToken, controller.signal);
        if (!controller.signal.aborted)
          session.updateProfile(accessToken, profile);
      }
      return readWithNetworkGrace(
        () =>
          api.listDevices(
            session.current()?.accessToken ?? accessToken,
            controller.signal,
          ),
        controller.signal,
      );
    })()
      .then((devices) => {
        if (!controller.signal.aborted)
          setListState({
            phase: "ready",
            devices: devices.filter((device) => device.status !== "REVOKED"),
          });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(error)) {
          void clearUnauthorizedSession(session.clear, setListState);
          return;
        }
        setListState({ phase: "error", message: listError(error) });
      });
    return () => controller.abort();
  }, [accessToken, sessionId, api, listAttempt, session]);

  if (activeSession === null || !accessToken) return null;

  async function revokeDevice() {
    if (
      confirmation === null ||
      confirmation.status === "REVOKED" ||
      revokeInFlight.current
    ) {
      return;
    }
    revokeInFlight.current = true;
    const controller = new AbortController();
    revokeController.current = controller;
    setRevokingId(confirmation.id);
    setActionError(null);
    setNotice(null);
    let localCleanupConfirmed = !confirmation.is_current;
    try {
      // Stop this computer's tunnel before invalidating the credentials it uses
      // for cleanup. Other devices keep their own connection/session lifecycle.
      if (confirmation.is_current && !deviceLimited(activeSession))
        await vpnConnection.disconnect(accessToken!);
      localCleanupConfirmed = true;
      if (session.current()?.sessionId !== activeSession?.sessionId) return;
      await revokeWithRetry(async () => {
        controller.signal.throwIfAborted();
        if (session.current()?.sessionId !== activeSession?.sessionId)
          throw new DOMException("Session changed", "AbortError");
        const token = await session.bearer(api);
        controller.signal.throwIfAborted();
        if (session.current()?.sessionId !== activeSession?.sessionId)
          throw new DOMException("Session changed", "AbortError");
        return api.revokeDevice(token, confirmation.id, controller.signal);
      }, controller.signal);
      if (session.current()?.sessionId !== activeSession?.sessionId) return;
      if (confirmation.is_current) {
        await session.clear();
        navigate("/login", { replace: true });
        return;
      }
      setConfirmation(null);
      setNotice(`Доступ устройства «${confirmation.device_name}» отозван.`);
      setListAttempt((value) => value + 1);
    } catch (error) {
      if (controller.signal.aborted) return;
      const current = session.current();
      if (current && current.sessionId !== activeSession?.sessionId) return;
      if (isUnauthorized(error) && localCleanupConfirmed) {
        await clearUnauthorizedSession(session.clear, setListState);
        if (confirmation.is_current && session.current() === null)
          navigate("/login", { replace: true });
        return;
      }
      setActionError(
        confirmation.is_current
          ? "Не удалось завершить сессию. Проверьте сеть и попробуйте снова."
          : revokeError(error),
      );
    } finally {
      revokeInFlight.current = false;
      setRevokingId(null);
    }
  }

  const canEdit =
    activeSession &&
    activeSession.plan !== "DEMO" &&
    !deviceLimited(activeSession);
  if (canEdit && editing && editing.owner === sessionId) {
    const target = editing.device;
    async function read(path: string, body?: unknown) {
      if (session.current()?.sessionId !== sessionId)
        throw Error("SESSION_CHANGED");
      const token = await session.bearer(api);
      if (session.current()?.sessionId !== sessionId)
        throw Error("SESSION_CHANGED");
      const response = await createHttpTransport()(
        new URL(path, config.backendBaseUrl),
        {
          method: body ? "POST" : "GET",
          body: body ? JSON.stringify(body) : undefined,
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(15000),
          cache: "no-store",
        },
      );
      if (!response.ok || session.current()?.sessionId !== sessionId)
        throw Error("PREFERENCES_UNAVAILABLE");
      return (await response.json()) as unknown;
    }
    return (
      <section className="devices-page">
        <RemoteEditor
          key={sessionId + target.id}
          name={target.device_name}
          language={getLanguage()}
          methods={connectionMethods}
          request={(change) =>
            read(
              "/devices/" + encodeURIComponent(target.id) + "/preferences",
              change,
            )
          }
          catalog={async () =>
            parseTrafficCatalog(await read("/vpn/traffic/services"))
          }
          close={() => setEditing(undefined)}
        />
      </section>
    );
  }
  return (
    <section className="devices-page" aria-labelledby="devices-title">
      <h1 id="devices-title">{t("устройства")}</h1>
      <p className="devices-limit">
        {t(
          activeSession.plan === "DEMO"
            ? "DEMO доступен на этом устройстве"
            : "в аккаунте может быть не более 5 активных устройств.",
        )}
        <br />
        {t(
          "отзовите доступ ненужного устройства, чтобы освободить место для нового.",
        )}
      </p>

      {deviceLimited(activeSession) && (
        <button
          disabled={revokingId !== null}
          onClick={() => setListAttempt((value) => value + 1)}
        >
          {t("обновить")}
        </button>
      )}
      {listState.phase === "loading" ? (
        <p role="status">{t("загружаем устройства…")}</p>
      ) : null}
      {listState.phase === "error" ? (
        <div className="account-error" role="alert">
          <p>{t(listState.message)}</p>
          <button
            type="button"
            onClick={() => setListAttempt((value) => value + 1)}
          >
            {t("повторить")}
          </button>
        </div>
      ) : null}
      {listState.phase === "ready" ? (
        listState.devices.length === 0 ? (
          <p className="devices-empty">{t("Устройств пока нет.")}</p>
        ) : (
          <ul className="device-list">
            {listState.devices.map((device) => (
              <li className="device-card device-target" key={device.id}>
                <div className="device-card__heading">
                  <div>
                    <h2>
                      {canEdit && sessionId && device.status === "ACTIVE" ? (
                        <button
                          className="device-open"
                          disabled={!!revokingId}
                          onClick={() =>
                            setEditing({ device, owner: sessionId })
                          }
                        >
                          {device.device_name}
                        </button>
                      ) : (
                        device.device_name
                      )}
                    </h2>
                    <p className="device-identity" title={device.id}>
                      id: {t(deviceIdentifier(device, listState.devices))}
                    </p>
                    <p className="device-dates">
                      {t("добавлено: ")}
                      <DeviceTime value={device.created_at} />
                      <br />
                      {t("последний вход:")}
                      {t(" ")}
                      <DeviceTime value={device.last_login_at} />
                    </p>
                  </div>
                  {device.is_current ? (
                    <span className="current-device">
                      {t("текущее устройство")}
                    </span>
                  ) : null}
                </div>
                <div className="device-card__footer">
                  <span
                    className={`device-status device-status--${device.status.toLowerCase()}`}
                  >
                    {t(
                      device.status === "ACTIVE"
                        ? "активно"
                        : "ожидает свободного места",
                    )}
                  </span>
                  {device.status !== "REVOKED" ? (
                    <button
                      className="revoke-button"
                      type="button"
                      disabled={revokingId !== null}
                      onClick={() => {
                        setConfirmation(device);
                        setActionError(null);
                      }}
                    >
                      {t(
                        device.is_current
                          ? "выйти на этом устройстве"
                          : "отозвать доступ",
                      )}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {confirmation ? (
        <ActionConfirmation
          title={
            confirmation.is_current
              ? "Выйти на этом устройстве?"
              : "Отозвать доступ?"
          }
          description={
            confirmation.is_current
              ? "VPN отключится, и откроется страница входа. Для нового подключения понадобится войти снова."
              : `Устройство «${confirmation.device_name}» выйдет из аккаунта, а все его активные сессии будут завершены.`
          }
          confirmLabel={
            revokingId
              ? "отзываем…"
              : confirmation.is_current
                ? "да, выйти"
                : "да, отозвать"
          }
          busy={revokingId !== null}
          danger
          onConfirm={() => void revokeDevice()}
          onCancel={() => setConfirmation(null)}
        >
          <p className="device-identity">id: {t(confirmation.id)}</p>
          {actionError ? (
            <p className="confirmation-error" role="alert">
              {t(actionError)}
            </p>
          ) : null}
        </ActionConfirmation>
      ) : null}
      {notice ? (
        <p className="device-notice" role="status">
          {t(notice)}
        </p>
      ) : null}
      {actionError && !confirmation ? (
        <p className="logout-error" role="alert">
          {t(actionError)}
        </p>
      ) : null}
    </section>
  );
}

async function clearUnauthorizedSession(
  clear: () => Promise<void>,
  setListState: (state: ListState) => void,
) {
  try {
    await clear();
  } catch {
    setListState({
      phase: "error",
      message: "Не удалось очистить защищённую сессию.",
    });
  }
}

function isUnauthorized(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === "AUTH_INVALID" || error.code === "AUTH_FORBIDDEN")
  );
}

function listError(error: unknown) {
  if (
    error instanceof ApiError &&
    (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT")
  ) {
    return "Не удалось подключиться. Проверьте сеть и попробуйте снова.";
  }
  return "Не удалось загрузить устройства. Попробуйте позже.";
}

function revokeError(error: unknown) {
  if (error instanceof ApiError && error.code === "DEVICE_NOT_FOUND") {
    return "Устройство уже удалено или недоступно. Обновите список.";
  }
  if (
    error instanceof ApiError &&
    (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT")
  ) {
    return "Не удалось отозвать доступ. Проверьте сеть и попробуйте снова.";
  }
  return "Не удалось отозвать доступ устройства. Попробуйте позже.";
}

function deviceIdentifier(device: DeviceResponse, devices: DeviceResponse[]) {
  const suffix = device.id.slice(-12);
  return devices.some(
    (other) => other.id !== device.id && other.id.endsWith(suffix),
  )
    ? device.id
    : suffix;
}

function DeviceTime({ value }: { readonly value?: string | null }) {
  useLanguage();
  if (!value || !Number.isFinite(Date.parse(value)))
    return <>{t("нет данных")}</>;
  return (
    <time dateTime={value} title={t("по времени этого устройства")}>
      {t(
        new Intl.DateTimeFormat(getLanguage(), {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(value)),
      )}
    </time>
  );
}
