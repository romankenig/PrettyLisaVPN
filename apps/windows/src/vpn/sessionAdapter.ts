import { ATTEMPT_TIMEOUT_MS } from "./connectionPolicy";
import type { HttpTransport } from "../native/http";
import type { ConnectionAdapter } from "./protocol";
import type { ConnectedVpnSession } from "./connection";
import type { ConnectionDetails } from "./connectionDetails";
import { getDeviceTrafficSelection, selectionAnalytics } from "./traffic";
import { vpnDeadline } from "./deadline";
import {
  diagnosticCode,
  type DiagnosticTrace,
  type DiagnosticStage,
  type DiagnosticOutcome,
  type ProbeObserver,
  type VpnDiagnosticJournal,
} from "./diagnostics";

interface Lease<C> {
  id: string;
  status: "PROVISIONING" | "READY" | "REVOKING" | "CLOSED";
  country: string;
  expires_at: string;
  heartbeat_seconds: number;
  configuration?: C;
  code?: string;
}
export interface SessionEngine<C> {
  prepare(fullTrafficOnly?: boolean): Promise<string>;
  start(
    configuration: C,
    context: { id: string; country: string },
  ): Promise<void>;
  stop(): Promise<void>;
  verify(
    configuration: C,
    id: string,
    token: string,
    observe?: ProbeObserver,
  ): Promise<boolean>;
  isUp(): Promise<boolean>;
}
export interface SessionAdapterOptions<C> {
  recovery?: { confirmed: boolean };
  journal?: VpnDiagnosticJournal;
  baseUrl: string;
  transport: HttpTransport;
  bearer: () => Promise<string>;
  lost: (code?: string) => void;
  fullTrafficOnly?: () => boolean;
  native: SessionEngine<C>;
  method: string;
  name: string;
  path: string;
  validate(configuration: C, id: string, country: string): void;
  details(configuration: C): ConnectionDetails;
}
/** Shared durable admission, cancellation and cleanup for every native runtime. */
export function createSessionAdapter<C>(
  options: SessionAdapterOptions<C>,
): ConnectionAdapter {
  const { native, method, name } = options;
  const base = new URL(options.path, options.baseUrl);
  let lease: Lease<C> | null = null;
  let allocated = false;
  let local = false;
  let heartbeat: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let outage: ReturnType<typeof setTimeout> | undefined;
  let epoch = 0;
  let connected = false;
  let failure: string | null = null;
  let healthFailures = 0;
  let lastVerifiedAt = 0;
  let trace: DiagnosticTrace | undefined;
  function beginTrace() {
    try {
      trace = options.journal?.begin(method);
    } catch {
      trace = undefined;
    }
  }
  function bindSession(id: string | null) {
    try {
      trace?.setSession(id);
    } catch {
      /* Optional diagnostics only. */
    }
  }
  function record(
    stage: DiagnosticStage,
    outcome: DiagnosticOutcome,
    data: Parameters<DiagnosticTrace["record"]>[2] = {},
    context = trace,
  ) {
    try {
      context?.record(stage, outcome, data);
    } catch {
      /* Diagnostic failures never affect VPN. */
    }
  }
  async function measure<T>(
    stage: DiagnosticStage,
    operation: () => Promise<T>,
    timeout_ms?: number,
    signal?: AbortSignal,
    negative?: string,
  ): Promise<T> {
    const context = trace,
      revision = epoch,
      start = performance.now();
    record(stage, "STARTED", { timeout_ms }, context);
    try {
      const value = await operation();
      const timedOut =
        signal?.aborted &&
        diagnosticCode(signal.reason) === "VPN_SETUP_TIMEOUT";
      const cancelled = !timedOut && (signal?.aborted || revision !== epoch);
      const failed = negative && value === false;
      record(
        stage,
        cancelled ? "CANCELLED" : timedOut || failed ? "FAILURE" : "SUCCESS",
        {
          duration_ms: performance.now() - start,
          timeout_ms,
          code: timedOut
            ? "VPN_SETUP_TIMEOUT"
            : cancelled
              ? "CANCELLED"
              : failed
                ? negative
                : undefined,
          consecutive_failures: failed ? healthFailures + 1 : healthFailures,
        },
        context,
      );
      return value;
    } catch (error) {
      const timedOut =
        signal?.aborted &&
        diagnosticCode(signal.reason) === "VPN_SETUP_TIMEOUT";
      const cancelled = !timedOut && (signal?.aborted || revision !== epoch);
      record(
        stage,
        cancelled ? "CANCELLED" : "FAILURE",
        {
          duration_ms: performance.now() - start,
          timeout_ms,
          code: timedOut
            ? "VPN_SETUP_TIMEOUT"
            : cancelled
              ? "CANCELLED"
              : diagnosticCode(error),
          consecutive_failures: healthFailures + 1,
        },
        context,
      );
      throw error;
    }
  }
  function probe(configuration: C, id: string, token: string) {
    const context = trace,
      revision = epoch;
    return native.verify(configuration, id, token, (event) => {
      if (revision !== epoch || failure) return;
      record(
        event.stage,
        event.outcome,
        {
          duration_ms: event.duration_ms,
          code: event.code,
          timeout_ms: event.timeout_ms ?? undefined,
          http_status_class: event.http_status_class ?? undefined,
          consecutive_failures:
            event.outcome === "FAILURE" ? healthFailures + 1 : healthFailures,
        },
        context,
      );
    });
  }
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1000));
  const check = (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (failure) throw new Error(failure);
  };
  function lost(code: string) {
    record("CONNECTION", "FAILURE", {
      code,
      consecutive_failures: healthFailures,
      fatal: true,
    });
    failure = code;
    clearTimeout(outage);
    clearTimeout(heartbeat);
    clearTimeout(expiry);
    // During setup the adapter throws into the sequential fallback executor.
    // Cancelling the manager here would also cancel all remaining methods.
    if (connected) {
      connected = false;
      options.lost(code);
    }
  }
  async function call(
    suffix = "",
    method = "GET",
    body?: object,
    request?: string,
    signal?: AbortSignal,
  ): Promise<Lease<C> | null> {
    signal?.throwIfAborted();
    const token = await options.bearer();
    signal?.throwIfAborted();
    const response = await options
      .transport(base.href + suffix, {
        method,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([
          AbortSignal.timeout(15_000),
          ...(signal ? [signal] : []),
        ]),
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(request ? { "Idempotency-Key": request } : {}),
        },
        ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
      })
      .catch(() => {
        throw new Error("VPN_NETWORK_ERROR");
      });
    if (!response.ok) {
      if (response.status >= 500) throw new Error("VPN_SERVER_UNAVAILABLE");
      const value = await response.json().catch(() => null);
      const code = value?.error?.code;
      throw new Error(
        typeof code === "string" && /^[A-Za-z_]{1,64}$/.test(code)
          ? code
          : "VPN_UNAVAILABLE",
      );
    }
    const value = (await response.json()) as Lease<C> | null;
    signal?.throwIfAborted();
    if (
      value &&
      (!/^[0-9a-f-]{36}$/.test(value.id) ||
        !["PROVISIONING", "READY", "REVOKING", "CLOSED"].includes(
          value.status,
        ) ||
        !Number.isFinite(Date.parse(value.expires_at)) ||
        value.heartbeat_seconds !== 30)
    )
      throw new Error("VPN_INVALID_RESPONSE");
    return value;
  }
  async function closeRemote() {
    // Deletion and reads are idempotent. A brief route/DNS transition after
    // native.stop must not strand fallback; unknown outcomes still fence it.
    const until = Date.now() + 60_000;
    async function cleanupCall(suffix: string, method = "GET") {
      for (;;) {
        try {
          return await call(suffix, method);
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !["VPN_NETWORK_ERROR", "VPN_SERVER_UNAVAILABLE"].includes(
              error.message,
            ) ||
            Date.now() >= until
          )
            throw error;
          await pause();
        }
      }
    }
    lease ??= await cleanupCall("/current");
    bindSession(lease?.id ?? null);
    if (!lease) {
      allocated = false;
      return;
    }
    if (lease.status !== "CLOSED") {
      await cleanupCall(`/${lease.id}`, "DELETE");
      while ((await cleanupCall(`/${lease.id}`))?.status !== "CLOSED") {
        if (Date.now() >= until) throw new Error("VPN_CLEANUP_PENDING");
        await pause();
      }
    }
    lease = null;
    allocated = false;
  }
  async function cleanup(recover = false) {
    let localError: unknown;
    try {
      await measure("CLEANUP_LOCAL", () => native.stop());
      local = false;
    } catch (error) {
      localError = error;
    }
    // Revocation is required even after a native/UAC failure. Otherwise the
    // server keeps renewing an abandoned grant and charging the whole account.
    if (recover || allocated || lease)
      await measure("CLEANUP_REMOTE", closeRemote, 60_000);
    if (localError) throw localError;
    if (options.recovery) options.recovery.confirmed = true;
  }
  function armDeadline(row: Lease<C>) {
    clearTimeout(expiry);
    expiry = setTimeout(
      () => lost("VPN_ACCESS_ENDED"),
      Math.max(
        0,
        Math.min(Date.parse(row.expires_at) - Date.now(), 2_147_000_000),
      ),
    );
  }
  function keepAlive(run: number) {
    heartbeat = setTimeout(async () => {
      try {
        if (run !== epoch || !lease) return;
        const row = await measure(
          "HEARTBEAT",
          () => call(`/${lease!.id}/heartbeat`, "POST"),
          15_000,
        );
        if (run !== epoch) return;
        if (
          !row ||
          !["PROVISIONING", "READY"].includes(row.status) ||
          Date.parse(row.expires_at) <= Date.now()
        )
          throw new Error(row?.code ?? "VPN_ACCESS_ENDED");
        lease = {
          ...row,
          configuration: row.configuration ?? lease?.configuration,
        };
        armDeadline(row);
        if (connected && local) {
          if (
            !(await measure(
              "RUNTIME_STATUS",
              () => native.isUp(),
              undefined,
              undefined,
              "VPN_TUNNEL_DOWN",
            ))
          ) {
            if (run === epoch && !failure) lost("VPN_TUNNEL_DOWN");
            return;
          }
          const configuration = lease.configuration;
          const verifyHealth = () =>
            measure(
              "VERIFY",
              async () => probe(configuration!, row.id, await options.bearer()),
              undefined,
              undefined,
              "VPN_EGRESS_MISMATCH",
            );
          const healthy =
            configuration !== undefined &&
            (await verifyHealth().catch(async (error: unknown) => {
              // A slow control-plane probe alone must not tear down a working
              // tunnel. Confirm transient failure once on the same live lease;
              // explicit egress rejection and revoked access are never retried.
              if (!isTransientHealthFailure(error)) throw error;
              await pause();
              if (run !== epoch || failure) return false;
              const up = await measure(
                "RUNTIME_STATUS",
                () => native.isUp(),
                undefined,
                undefined,
                "VPN_TUNNEL_DOWN",
              );
              if (run !== epoch || failure) return false;
              if (!up) {
                lost("VPN_TUNNEL_DOWN");
                return false;
              }
              return verifyHealth();
            }));
          if (run !== epoch || failure) return;
          if (!healthy) throw new Error("VPN_EGRESS_MISMATCH");
        }
        healthFailures = 0;
        lastVerifiedAt = performance.now();
        clearTimeout(outage);
        keepAlive(run);
      } catch (error) {
        if (run !== epoch || failure) return;
        // Tauri rejects with a string. Preserve only machine codes, never raw
        // exceptions/configuration, so a DNS/HTTPS failure remains diagnosable.
        const raw = error instanceof Error ? error.message : error;
        const code =
          typeof raw === "string" && /^[A-Z_]{1,64}$/.test(raw)
            ? raw
            : "VPN_CONNECTION_LOST";
        // A 5xx from the API is not evidence that the tunnel stopped. Retain the
        // last verified tunnel briefly, bounded by both this grace and the lease
        // expiry timer. Revoked access and native DOWN still stop immediately.
        if (
          connected &&
          local &&
          ["VPN_SERVER_UNAVAILABLE", "VPN_NETWORK_ERROR"].includes(code)
        ) {
          if (performance.now() - lastVerifiedAt >= 120_000) {
            lost(code);
            return;
          }
          clearTimeout(outage);
          outage = setTimeout(
            () => {
              if (run === epoch && !failure) lost(code);
            },
            Math.max(0, 120_000 - (performance.now() - lastVerifiedAt)),
          );
          const up = await measure(
            "RUNTIME_STATUS",
            () => native.isUp(),
            undefined,
            undefined,
            "VPN_TUNNEL_DOWN",
          ).catch(() => false);
          if (run !== epoch || failure) return;
          if (!up) lost("VPN_TUNNEL_DOWN");
          else keepAlive(run);
          return;
        }
        if (isTerminalVpnFailure(code) || ++healthFailures >= 2) lost(code);
        else keepAlive(run);
      }
    }, 30_000);
  }
  return {
    id: method,
    name,
    recover: () => {
      beginTrace();
      return cleanup(true);
    },
    async connect(selection, signal) {
      beginTrace();
      record("CONNECTION", "STARTED", { timeout_ms: ATTEMPT_TIMEOUT_MS });
      try {
        connected = false;
        failure = null;
        healthFailures = 0;
        // Reconcile on startup and cleanup after every attempt already establish this boundary.
        if (!options.recovery?.confirmed) await cleanup(true);
        if (options.recovery) options.recovery.confirmed = false;
        check(signal);
        const analytics = selectionAnalytics(
          getDeviceTrafficSelection().current(),
          options.fullTrafficOnly?.(),
        );
        const publicKey = await measure(
          "PREPARE",
          () =>
            options.fullTrafficOnly?.()
              ? native.prepare(true)
              : native.prepare(),
          undefined,
          signal,
        );
        check(signal);
        allocated = true; // An ambiguous POST still requires lookup and confirmed removal.
        lease = await measure(
          "ADMISSION",
          () =>
            call(
              "",
              "POST",
              {
                public_key: publicKey,
                ...analytics,
                method,
                country:
                  selection.mode === "COUNTRY"
                    ? selection.country_code
                    : "AUTO",
              },
              crypto.randomUUID(),
            ),
          15_000,
          signal,
        );
        if (!lease) throw new Error("VPN_INVALID_RESPONSE");
        bindSession(lease.id);
        const run = ++epoch;
        armDeadline(lease);
        keepAlive(run);
        await measure(
          "PROVISIONING",
          () =>
            vpnDeadline(15_000, signal, "VPN_SETUP_TIMEOUT", async (budget) => {
              while (lease?.status === "PROVISIONING") {
                check(budget);
                await new Promise<void>((resolve) => setTimeout(resolve, 250));
                check(budget);
                const next = await call(
                  `/${lease.id}`,
                  "GET",
                  undefined,
                  undefined,
                  budget,
                );
                check(budget);
                if (!next) throw new Error("VPN_INVALID_RESPONSE");
                lease = next;
              }
            }),
          15_000,
          signal,
        );
        check(signal);
        if (lease.status !== "READY" || !lease.configuration)
          throw new Error("VPN_SETUP_FAILED");
        const row = lease,
          configuration = lease.configuration;
        options.validate(configuration, row.id, row.country);
        await measure(
          "RUNTIME_START",
          () =>
            native.start(configuration, { id: row.id, country: row.country }),
          undefined,
          signal,
        );
        local = true;
        check(signal);
        // DNS and HTTPS are bound by the native implementation to the allocated tunnel IP.
        const verified = await measure(
          "VERIFY",
          () =>
            vpnDeadline(
              8_000,
              signal,
              "VPN_VERIFICATION_FAILED",
              async (budget) => {
                const attemptProbe = async () => {
                  const token = await options.bearer();
                  check(budget);
                  const result = await probe(configuration, row.id, token);
                  check(budget);
                  return result;
                };
                try {
                  return await attemptProbe();
                } catch {
                  check(budget);
                  if (
                    !(await measure(
                      "RUNTIME_STATUS",
                      () => native.isUp(),
                      undefined,
                      budget,
                      "VPN_TUNNEL_DOWN",
                    ))
                  )
                    throw new Error("VPN_VERIFICATION_FAILED");
                  await pause();
                  check(budget);
                  // One cold-route retry on this lease; an explicit mismatch is final.
                  return attemptProbe();
                }
              },
            ),
          8_000,
          signal,
          "VPN_EGRESS_MISMATCH",
        );
        if (!verified) throw new Error("VPN_EGRESS_MISMATCH");
        check(signal);
        connected = true;
        lastVerifiedAt = performance.now();
        record("CONNECTION", "SUCCESS");
        const session: ConnectedVpnSession = {
          sessionId: row.id,
          countryCode: row.country,
          expiresAt: row.expires_at,
          remainingSeconds: null,
        };
        return {
          connected: true,
          internetVerified: true,
          session,
          details: options.details(configuration),
        };
      } catch (error) {
        const timedOut =
          signal.aborted &&
          signal.reason instanceof Error &&
          signal.reason.message === "VPN_SETUP_TIMEOUT";
        record(
          "CONNECTION",
          signal.aborted && !timedOut ? "CANCELLED" : "FAILURE",
          {
            code: timedOut
              ? "VPN_SETUP_TIMEOUT"
              : signal.aborted
                ? "CANCELLED"
                : diagnosticCode(error),
            timeout_ms: ATTEMPT_TIMEOUT_MS,
            fatal: !signal.aborted || timedOut,
          },
        );
        throw error;
      }
    },
    async disconnect() {
      epoch++;
      connected = false;
      failure = null;
      clearTimeout(outage);
      clearTimeout(heartbeat);
      clearTimeout(expiry);
      // Also stop an install that succeeded while its caller was being cancelled.
      await cleanup();
    },
  };
}

export function isTerminalVpnFailure(code: string): boolean {
  return /^(VPN_ACCESS_ENDED|VPN_SESSION_EXPIRED|FREE_QUOTA_EXHAUSTED|FREE_DAILY_LIMIT_REACHED|FREE_QUOTA_RESERVED|DEMO_QUOTA_EXHAUSTED|REGISTRATION_REQUIRED|ACCOUNT_UNAVAILABLE|AUTH_.*|DEVICE_REVOKED)$/.test(
    code,
  );
}

function isTransientHealthFailure(error: unknown): boolean {
  return [
    "VPN_DNS_TIMEOUT",
    "VPN_DNS_FAILED",
    "VPN_HTTPS_TIMEOUT",
    "VPN_HTTPS_FAILED",
    "VPN_SERVER_UNAVAILABLE",
    "VPN_NETWORK_ERROR",
  ].includes(diagnosticCode(error));
}
