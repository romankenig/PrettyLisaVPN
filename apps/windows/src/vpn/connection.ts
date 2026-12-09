import { ATTEMPT_TIMEOUT_MS } from "./connectionPolicy";
import { isTerminalVpnFailure } from "./sessionAdapter";
import type { ConnectionAdapter, ProtocolStatus } from "./protocol";
import type { VpnLocationSelection } from "./selection";
import type { ConnectionDetails } from "./connectionDetails";
import type { ConnectionAttempt } from "./attempt";
import { createMethodPreference } from "./methodPreference";
import type { VpnDiagnosticJournal } from "./diagnostics";

export interface ConnectedVpnSession {
  readonly sessionId: string;
  readonly countryCode: string;
  readonly expiresAt: string | null;
  readonly remainingSeconds: number | null;
}
export type VpnConnectionState =
  | {
      readonly phase: "RECONCILING" | "CONNECTING";
      readonly backend: "UNKNOWN" | "ACTIVE" | "NONE";
      readonly tunnel: "UNKNOWN" | "DOWN";
      readonly session?: ConnectedVpnSession;
      readonly attempt?: ConnectionAttempt;
    }
  | {
      readonly phase: "DISCONNECTING";
      readonly backend: "ACTIVE";
      readonly tunnel: ProtocolStatus;
      readonly session?: ConnectedVpnSession;
    }
  | {
      readonly phase: "DISCONNECTED";
      readonly backend: "NONE" | "UNAVAILABLE";
      readonly tunnel: "DOWN";
      readonly session?: ConnectedVpnSession;
    }
  | {
      readonly phase: "CONNECTED";
      readonly backend: "ACTIVE";
      readonly tunnel: "UP";
      readonly session: ConnectedVpnSession;
    }
  | {
      readonly phase:
        "TUNNEL_ESTABLISHED" | "VERIFYING_INTERNET" | "DEGRADED" | "FAILED";
      readonly backend: "ACTIVE" | "NONE" | "UNAVAILABLE";
      readonly tunnel: ProtocolStatus | "UNAVAILABLE";
      readonly session?: ConnectedVpnSession;
      readonly failure_code?: string;
      readonly cleanupPending?: boolean;
      readonly exhausted?: boolean;
      readonly attempt?: ConnectionAttempt;
    }
  | {
      readonly phase: "UNAVAILABLE";
      readonly backend: "ACTIVE" | "NONE" | "UNAVAILABLE";
      readonly tunnel: ProtocolStatus | "UNAVAILABLE";
      readonly reason:
        "BACKEND_UNAVAILABLE" | "TUNNEL_UNAVAILABLE" | "CONNECTION_FAILED";
      readonly session?: ConnectedVpnSession;
    };

export interface VpnConnectionManager {
  readonly diagnosticJournal?: VpnDiagnosticJournal;
  /** Read-only probe for pre-login locale detection; never starts or stops a tunnel. */
  localTunnelStatus?(): Promise<ProtocolStatus>;
  connectionDetails?(): Promise<ConnectionDetails | null>;
  readonly current: () => VpnConnectionState;
  readonly subscribe: (listener: () => void) => () => void;
  reconcile(accessToken: string): Promise<void>;
  connect(accessToken: string, selection: VpnLocationSelection): Promise<void>;
  disconnect(accessToken: string): Promise<void>;
  resetMethods?(
    accessToken: string,
    selection: VpnLocationSelection,
  ): Promise<void>;
  setOwner?(owner: string | null): void;
  dispose(): void;
  connectionLost?(code?: string): Promise<void>;
}

export class VpnConnectionError extends Error {
  constructor(
    readonly code:
      | "CONNECTION_IN_PROGRESS"
      | "COUNTRY_UNAVAILABLE"
      | "VPN_UNAVAILABLE"
      | "LOCAL_TUNNEL_FAILED"
      | "VPN_TRAFFIC_INTERCEPTED"
      | "LOCAL_TUNNEL_STOP_FAILED"
      | "CONNECTION_FAILED"
      | string,
  ) {
    super(code);
    this.name = "VpnConnectionError";
  }
}

/** Every native adapter shares the sequential executor and confirmed cleanup boundary. */
export function createVpnConnectionManager(
  adapters: readonly ConnectionAdapter[],
  preference = createMethodPreference(),
  enabledMethods: () => readonly string[] | null = () => null,
  beforeConnect?: (signal: AbortSignal) => Promise<void>,
  diagnosticJournal?: VpnDiagnosticJournal,
): VpnConnectionManager {
  const idle = (): VpnConnectionState => ({
    phase: "DISCONNECTED",
    backend: "NONE",
    tunnel: "DOWN",
  });
  let state = idle();
  let details: ConnectionDetails | null = null;
  let owner: string | null = null;
  let active: ConnectionAdapter | null = null;
  let run: { controller: AbortController; done: Promise<void> } | null = null;
  let stopping: Promise<void> | null = null;
  let disposed = false;
  let intentRevision = 0;
  let recoveredOwner: string | null = null;
  const listeners = new Set<() => void>();
  const emit = (value: VpnConnectionState) => {
    state = value;
    listeners.forEach((listener) => listener());
  };
  const fail = (method: string, code: string, exhausted = false) =>
    emit({
      phase: "FAILED",
      backend: code === "CLEANUP_FAILED" ? "UNAVAILABLE" : "NONE",
      tunnel: code === "CLEANUP_FAILED" ? "UNAVAILABLE" : "DOWN",
      failure_code: code,
      ...(exhausted ? { exhausted: true } : {}),
      attempt: { method, previousMethod: null, retry: false },
    });

  const disconnect = async () => {
    if (stopping) return stopping;
    run?.controller.abort();
    // Publish cancellation before waiting for adapter cleanup.
    if (run || active)
      emit({ phase: "DISCONNECTING", backend: "ACTIVE", tunnel: "DOWN" });
    const completion = run?.done;
    stopping = (async () => {
      // A failed attempt has already retained its adapter for cleanup below.
      // Do not let its rejected promise prevent the explicit stop/retry.
      await completion?.catch(() => {});
      if (active) {
        await active.disconnect();
        active = null;
      }
      details = null;
      emit(idle());
    })();
    try {
      await stopping;
    } catch (error) {
      fail("", "CLEANUP_FAILED");
      throw error;
    } finally {
      stopping = null;
    }
  };

  const manager: VpnConnectionManager = {
    diagnosticJournal,
    current: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async localTunnelStatus() {
      return active ? "UP" : "DOWN";
    },
    async connectionDetails() {
      return details;
    },
    async reconcile() {
      if (
        !owner ||
        recoveredOwner === owner ||
        active ||
        run ||
        stopping ||
        disposed
      )
        return;
      const adapter = adapters.find((item) => item.recover);
      if (!adapter) return;
      active = adapter;
      const account = owner;
      emit({ phase: "RECONCILING", backend: "UNKNOWN", tunnel: "UNKNOWN" });
      stopping = (async () => {
        try {
          await adapter.recover!();
          active = null;
          recoveredOwner = account;
          emit(idle());
        } catch {
          fail(adapter.name, "CLEANUP_FAILED");
        } finally {
          stopping = null;
        }
      })();
      await stopping;
    },
    setOwner(value) {
      diagnosticJournal?.setOwner(value);
      if (owner !== value) {
        intentRevision++;
        owner = value;
        void disconnect().catch(() => fail("", "CLEANUP_FAILED"));
      }
    },
    async connect(_accessToken, selection) {
      if (disposed || run || stopping || active) return;
      intentRevision++;
      const current = {
        controller: new AbortController(),
        done: Promise.resolve(),
      };
      run = current;
      current.done = (async () => {
        if (beforeConnect) {
          emit({ phase: "CONNECTING", backend: "NONE", tunnel: "DOWN" });
          try {
            await beforeConnect(current.controller.signal);
          } catch (error) {
            if (!current.controller.signal.aborted)
              fail(
                "",
                typeof error === "string" && /^[A-Z_]{1,64}$/.test(error)
                  ? error
                  : "VPN_CONFLICT",
              );
            return;
          }
        }
        let previousMethod: string | null = null;
        let firstFailure: string | null = null;
        const preferred = preference.current();
        const enabled = enabledMethods();
        const allowed = adapters.filter(
          (adapter) => enabled === null || enabled.includes(adapter.id),
        );
        if (enabled)
          allowed.sort((a, b) => enabled.indexOf(a.id) - enabled.indexOf(b.id));
        const ordered = [
          ...allowed.filter((adapter) => adapter.id === preferred),
          ...allowed.filter((adapter) => adapter.id !== preferred),
        ];
        for (const [index, adapter] of ordered.entries()) {
          if (current.controller.signal.aborted) return;
          emit({
            phase: "CONNECTING",
            backend: "NONE",
            tunnel: "DOWN",
            attempt: {
              method: adapter.name,
              previousMethod,
              retry: previousMethod !== null,
              index: index + 1,
              total: ordered.length,
            },
          });
          let attemptFailure: string | null = null;
          const attemptController = new AbortController();
          const cancel = () =>
            attemptController.abort(current.controller.signal.reason);
          current.controller.signal.addEventListener("abort", cancel, {
            once: true,
          });
          const timer = setTimeout(() => {
            attemptController.abort(new Error("VPN_SETUP_TIMEOUT"));
            // Native work must settle before cleanup: never overlap late installs.
            if (!current.controller.signal.aborted)
              emit({
                phase: "CONNECTING",
                backend: "NONE",
                tunnel: "DOWN",
                attempt: {
                  method: adapter.name,
                  previousMethod,
                  retry: previousMethod !== null,
                  index: index + 1,
                  total: ordered.length,
                  cleaning: true,
                },
              });
          }, ATTEMPT_TIMEOUT_MS);
          try {
            const result = await adapter.connect(
              selection,
              attemptController.signal,
            );
            if (
              !attemptController.signal.aborted &&
              result.connected &&
              result.internetVerified
            ) {
              active = adapter;
              details = result.details;
              preference.remember(adapter.id);
              emit({
                phase: "CONNECTED",
                backend: "ACTIVE",
                tunnel: "UP",
                session: result.session ?? {
                  sessionId: adapter.id,
                  countryCode:
                    selection.mode === "COUNTRY"
                      ? selection.country_code
                      : "AUTO",
                  expiresAt: null,
                  remainingSeconds: null,
                },
              });
              return;
            }
          } catch (error) {
            const code =
              error instanceof Error
                ? error.message
                : typeof error === "string"
                  ? error
                  : "";
            if (/^[A-Z_]{1,64}$/.test(code)) {
              firstFailure ??= code;
              attemptFailure = code;
            }
            /* An individual adapter failure continues after cleanup. */
          } finally {
            clearTimeout(timer);
            current.controller.signal.removeEventListener("abort", cancel);
          }
          if (!current.controller.signal.aborted)
            emit({
              phase: "CONNECTING",
              backend: "NONE",
              tunnel: "DOWN",
              attempt: {
                method: adapter.name,
                previousMethod,
                retry: previousMethod !== null,
                index: index + 1,
                total: ordered.length,
                cleaning: true,
              },
            });
          try {
            await adapter.disconnect();
          } catch (error) {
            active = adapter;
            throw error;
          }
          if (current.controller.signal.aborted) return;
          if (attemptFailure && isTerminalVpnFailure(attemptFailure)) {
            fail(adapter.name, attemptFailure);
            return;
          }
          previousMethod = adapter.name;
        }
        if (!current.controller.signal.aborted)
          fail(previousMethod ?? "", firstFailure ?? "METHODS_EXHAUSTED", true);
      })()
        .catch(() => {
          if (!current.controller.signal.aborted)
            fail(
              ("attempt" in state ? state.attempt?.method : "") ?? "",
              "CLEANUP_FAILED",
            );
        })
        .finally(() => {
          if (run === current) run = null;
        });
      await current.done;
    },
    disconnect() {
      intentRevision++;
      return disconnect();
    },
    async resetMethods(accessToken, selection) {
      if (disposed || run || stopping) return;
      const revision = ++intentRevision;
      const expectedOwner = owner;
      preference.clear();
      await disconnect();
      if (revision === intentRevision && owner === expectedOwner && !disposed)
        await manager.connect(accessToken, selection);
    },
    async connectionLost(code = "VPN_CONNECTION_LOST") {
      if (run || !active) return;
      const method = active.name;
      try {
        await disconnect();
        fail(method, code);
      } catch {
        fail(method, "CLEANUP_FAILED");
      }
    },
    dispose() {
      diagnosticJournal?.setOwner(null);
      intentRevision++;
      disposed = true;
      void disconnect().catch(() => fail("", "CLEANUP_FAILED"));
      listeners.clear();
    },
  };
  return manager;
}
