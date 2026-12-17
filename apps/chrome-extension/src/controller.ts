import { report, resolveRemote } from "../../../packages/client-routing/remote";
import { createMessagesClient } from "./messages-client";
import {
  isMethod,
  allMethods,
  parseMethods,
  candidateMethods,
  type Method,
} from "./methods";
import { nativeProfile, type NativePort } from "./native";
import { parseBilling, portalURL } from "./billing";
import { parseDevices } from "./devices";
import {
  collectDiagnostics,
  diagnosticEvent,
  type DiagnosticEvent,
} from "./diagnostics";
import { SupportClient, type SupportInput, type SupportStore } from "./support";
import {
  emptyTraffic,
  routingPolicy,
  parseTrafficCatalog,
  type TrafficSelection,
  type RoutingPolicy,
} from "../../../packages/client-routing/traffic";
import {
  API,
  PROBE,
  UUID,
  errorCode,
  validateLease,
  type Account,
  type Country,
  type Lease,
  type Phase,
  type ProxyConfig,
  type Session,
  type Snapshot,
} from "./model";

export interface PrivateState {
  connectionAttemptFailed?: boolean;
  automaticMethod?: boolean;
  switchingMethod?: boolean;
  attemptedMethods?: Method[];
  uiDetached?: boolean;
  cleanupSessions?: {
    session: Session;
    leaseId?: string;
    pending?: PrivateState["pending"];
  }[];
  selectedMethods?: Method[];
  automaticMethods?: Method[];
  lastSuccessfulMethod?: Method;
  method?: Method;
  nativeAvailable?: boolean;
  nativeKey?: string;
  nativeProxy?: ProxyConfig;
  diagnostics?: DiagnosticEvent[];
  traffic?: TrafficSelection;
  session?: Session;
  otpEmail?: string;
  otpResendAt?: number;
  lease?: Lease;
  pending?: { id: string; key: string; country: string; method?: Method };
  wanted: boolean;
  phase: Phase;
  error: string | null;
  account: Account | null;
  countries: Country[];
  backend: string | null;
  ip: string | null;
}
export interface Ports {
  native?: NativePort;
  componentRequired?: boolean;
  foregroundPending?(): boolean;
  supportStore?: SupportStore;
  appVersion?: string;
  load(): Promise<Partial<PrivateState> | undefined>;
  save(value: PrivateState): Promise<void>;
  installation(): Promise<string>;
  apply(proxy: ProxyConfig, routing?: RoutingPolicy): Promise<void>;
  clear(): Promise<void>;
  verify(proxy: ProxyConfig, routing?: RoutingPolicy): Promise<void>;
  fetch: typeof fetch;
  sleep(ms: number): Promise<void>;
}
export class Controller {
  state: PrivateState = {
    wanted: false,
    phase: "DISCONNECTED",
    error: null,
    account: null,
    countries: [],
    backend: null,
    ip: null,
  };
  private refresh?: Promise<void>;
  private connectionBudget?: AbortSignal;
  private preparingMethod = false;
  private fallbackActive = false;
  // Process-local only: a confirmed close makes another /current round trip
  // redundant during fallback. Admission still rejects a concurrent server lease.
  private serverLeaseAbsent = false;
  private leasePreflight?: Promise<void>;
  private async pauseConnection(ms: number) {
    const signal = this.connectionBudget;
    if (!signal) return this.io.sleep(ms);
    if (signal.aborted) throw Error("CONNECTION_TIMEOUT");
    let onAbort: () => void = () => {};
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(Error("CONNECTION_TIMEOUT"));
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      await Promise.race([this.io.sleep(ms), aborted]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }
  private async withinConnectionBudget<T>(
    ms: number,
    task: () => Promise<T>,
  ): Promise<T> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), ms);
    this.connectionBudget = abort.signal;
    try {
      const value = await task();
      if (abort.signal.aborted) throw Error("CONNECTION_TIMEOUT");
      return value;
    } catch (error) {
      if (abort.signal.aborted && !this.cancelled)
        throw Error("CONNECTION_TIMEOUT");
      throw error;
    } finally {
      clearTimeout(timer);
      this.connectionBudget = undefined;
    }
  }
  async resetMethods(country: string) {
    this.requireActiveDevice();
    if (!this.state.session) throw Error("SIGN_IN_REQUIRED");
    if (!/^(AUTO|[A-Z]{2})$/.test(country)) throw Error("INVALID_COUNTRY");
    delete this.state.lastSuccessfulMethod;
    await this.persist();
    const epoch = this.cancelEpoch;
    await this.withinConnectionBudget(8000, () => this.disconnect(true));
    if (this.cancelEpoch !== epoch + 1) return;
    if (this.state.lease || this.state.pending || this.state.error)
      throw Error("VPN_CLEANUP_PENDING");
    await this.connect(country);
  }
  private cancelled = false;
  private cancelEpoch = 0;
  private probeAbort?: AbortController;
  private accountAbort?: AbortController;
  interruptAccountRefresh() {
    this.accountAbort?.abort();
  }
  private requests = new Set<AbortController>();
  interruptProbe() {
    this.probeAbort?.abort();
  }
  constructor(private readonly io: Ports) {}
  // Serialized by the worker. Discovery must never replace a running proxy.
  async checkComponent() {
    if (this.state.wanted || this.state.lease || this.state.pending) return;
    const available = (await this.io.native?.available()) ?? false;
    let ready = false;
    if (available) {
      try {
        await this.io.installation();
        ready = true;
      } catch {
        // The setup screen offers repair before requesting an email code.
      }
    }
    if (this.state.nativeAvailable !== ready) {
      this.state.nativeAvailable = ready;
      if (
        ready &&
        [
          "NATIVE_UNAVAILABLE",
          "NATIVE_IDENTITY_UNAVAILABLE",
          "COMPONENT_REQUIRED",
        ].includes(this.state.error ?? "")
      )
        this.state.error = null;
      await this.persist();
    }
  }
  private async requireComponent() {
    if (!this.io.componentRequired) return;
    await this.checkComponent();
    if (!this.state.nativeAvailable) throw Error("COMPONENT_REQUIRED");
  }
  async init() {
    this.state = { ...this.state, ...(await this.io.load()) };
    try {
      this.state.selectedMethods = parseMethods(this.state.selectedMethods);
    } catch {
      this.state.selectedMethods = [...allMethods];
    }
    this.state.traffic ??= { ...emptyTraffic(), preset_defaults: true };
    try {
      for (const mode of ["all", "include", "exclude"] as const)
        routingPolicy({ ...(this.state.traffic ?? emptyTraffic()), mode });
    } catch {
      this.state.traffic = emptyTraffic();
    }
    if (!this.state.session) {
      this.state.wanted = false;
    }
    this.state.nativeAvailable = (await this.io.native?.available()) ?? false;
    if (this.state.nativeAvailable) {
      try {
        await this.io.installation();
      } catch (error) {
        this.state.nativeAvailable = false;
        this.state.error = errorCode(error);
      }
    }
    if (!isMethod(this.state.method))
      this.state.method = this.state.nativeAvailable
        ? "wireguard"
        : "https_proxy";
    // A new host never inherits another process's loopback credentials.
    delete this.state.nativeProxy;
    // Browser exit drops lease credentials, while Chrome proxy settings persist.
    // Keep auth but remove stale overrides; reconnect requires a fresh lease.
    if (!this.state.wanted) await this.io.clear();
    // A stored badge is not evidence after worker suspension or network changes.
    this.state.phase = this.state.wanted
      ? this.state.connectionAttemptFailed
        ? "FAILED"
        : "VERIFYING"
      : "DISCONNECTED";
    await this.persist();
  }
  private persist() {
    const event = diagnosticEvent(this.state);
    const previous = this.state.diagnostics?.at(-1);
    if (
      !previous ||
      previous.phase !== event.phase ||
      previous.code !== event.code
    ) {
      this.state.diagnostics = [...(this.state.diagnostics ?? []), event]
        .filter((item) => Date.parse(item.at) >= Date.now() - 7 * 86400000)
        .slice(-100);
    }
    return this.io.save(this.state);
  }
  snapshot(): Snapshot {
    return {
      automaticMethod: this.state.automaticMethod !== false,
      attemptedMethods: this.state.attemptedMethods ?? [],
      ...(this.state.switchingMethod ? { switchingMethod: true } : {}),
      ...(this.preparingMethod ? { preparingMethod: true } : {}),
      method: this.state.method ?? "https_proxy",
      selectedMethods: this.state.selectedMethods ?? [
        this.state.method ?? "https_proxy",
      ],
      nativeAvailable: this.state.nativeAvailable ?? false,
      traffic: this.state.traffic ?? emptyTraffic(),
      phase: this.state.uiDetached ? "DISCONNECTED" : this.state.phase,
      error: this.state.uiDetached ? null : this.state.error,
      signedIn: Boolean(this.state.session),
      messageSession: this.state.session?.session_id,
      deviceLimitReached: this.deviceLimited,
      otpEmail: this.state.session ? null : (this.state.otpEmail ?? null),
      otpResendAt: this.state.otpResendAt ?? 0,
      account: this.state.account,
      countries: this.state.countries,
      backend: this.state.backend,
      ip: this.state.phase === "CONNECTED" ? this.state.ip : null,
      country: this.state.lease?.country ?? null,
      expires: this.state.lease?.expires_at ?? null,
      cleanupPending:
        !this.state.uiDetached &&
        !this.state.wanted &&
        Boolean(this.state.lease || this.state.pending),
    };
  }
  async fail(error: unknown) {
    this.state.phase = "FAILED";
    this.state.error = errorCode(error);
    this.state.ip = null;
    await this.persist();
  }
  cancel() {
    this.interruptProbe();
    for (const request of this.requests) request.abort();
    this.cancelEpoch++;
    this.cancelled = true;
    this.state.wanted = false;
  }
  routing(): RoutingPolicy {
    // Selection applies in Chrome's PAC, including native loopback proxies.
    // Honor the explicit automatic-route preference. Verification is always
    // pinned to the encrypted route independently of per-site fallback.
    return routingPolicy({
      ...(this.state.traffic ?? emptyTraffic()),
      ...(this.state.account?.plan === "DEMO" ? { mode: "all" as const } : {}),
      ...(!this.fallbackActive ? { automatic_route: false } : {}),
    });
  }
  async saveTraffic(selection: TrafficSelection) {
    this.requireActiveDevice();
    for (const mode of ["all", "include", "exclude"] as const)
      routingPolicy({ ...selection, mode });
    routingPolicy(selection);
    await this.disconnect();
    if (this.state.lease || this.state.pending || this.state.error)
      throw new Error("VPN_CLEANUP_PENDING");
    this.state.traffic = structuredClone(selection);
    await this.persist();
  }
  async syncPreferences() {
    const account = this.state.account;
    if (
      !account ||
      account.plan === "DEMO" ||
      account.device_limit_reached ||
      !this.state.session
    )
      return;
    const local = this.state.traffic ?? emptyTraffic();
    const order = this.state.selectedMethods ?? allMethods;
    const available: Method[] = this.state.nativeAvailable
      ? allMethods
      : ["https_proxy"];
    const value = await this.request(
      "/devices/preferences/sync",
      this.json(
        report(local, available.length === 1 ? available : order, available),
      ),
    );
    if (
      (value as { pending: boolean }).pending !== true ||
      this.state.lease ||
      this.state.wanted ||
      this.state.pending
    )
      return;
    const next = resolveRemote(
      value,
      local,
      await this.trafficCatalog(),
      available,
    );
    if (
      this.state.account !== account ||
      this.state.lease ||
      this.state.wanted ||
      this.state.pending
    )
      return;
    const selected = parseMethods(
      next.methods.length ? next.methods : available,
    );
    this.state.traffic = next.traffic;
    this.state.selectedMethods = selected;
    this.state.automaticMethod = selected.length > 1;
    this.state.method = selected[0];
    await this.persist();
  }
  async devicePreferences(expected: string, id: string, change?: unknown) {
    this.messageSession(expected);
    if (!UUID.test(id)) throw Error("INVALID_REQUEST");
    const result = await this.request(
      "/devices/" + id + "/preferences",
      change === undefined ? {} : this.json(change),
    );
    this.messageSession(expected);
    return result;
  }
  async trafficCatalog() {
    this.requireActiveDevice();
    return parseTrafficCatalog(await this.request("/vpn/traffic/services"));
  }
  private async request(
    path: string,
    options: RequestInit = {},
    authenticated = true,
    retry = true,
    origin: typeof API | typeof PROBE = API,
    probeSignal?: AbortSignal,
    interruption = "PROBE_INTERRUPTED",
  ): Promise<unknown> {
    probeSignal ??= this.connectionBudget;
    if (this.connectionBudget?.aborted) throw Error("CONNECTION_TIMEOUT");
    const headers = new Headers(options.headers);
    if (authenticated) {
      if (!this.state.session) throw new Error("SIGN_IN_REQUIRED");
      headers.set("Authorization", "Bearer " + this.state.session.access_token);
      if (this.io.appVersion && origin === API)
        headers.set("X-PrettyLisaVPN-App-Version", this.io.appVersion);
      if (path.startsWith("/vpn/"))
        headers.set("X-PrettyLisaVPN-Proxy-IP", "1");
    }
    let response: Response;
    let raw: string;
    const cancelled = new AbortController();
    const epoch = this.cancelEpoch;
    this.requests.add(cancelled);
    try {
      response = await this.io.fetch(origin + path, {
        ...options,
        headers,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([
          AbortSignal.timeout(origin === PROBE ? 8000 : 15000),
          cancelled.signal,
          ...(this.connectionBudget ? [this.connectionBudget] : []),
          ...(probeSignal ? [probeSignal] : []),
        ]),
      });
      raw = await response.text();
    } catch {
      if (cancelled.signal.aborted) throw new Error("OPERATION_CANCELLED");
      if (this.connectionBudget?.aborted) throw Error("CONNECTION_TIMEOUT");
      if (probeSignal?.aborted) throw new Error(interruption);
      throw new Error("NETWORK_ERROR");
    } finally {
      this.requests.delete(cancelled);
    }
    if (epoch !== this.cancelEpoch) throw new Error("OPERATION_CANCELLED");
    if (response.status === 401 && authenticated && retry) {
      this.refresh ??= this.refreshSession().finally(() => {
        this.refresh = undefined;
      });
      if (probeSignal) {
        let onAbort!: () => void;
        try {
          await Promise.race([
            this.refresh,
            new Promise<never>((_resolve, reject) => {
              onAbort = () => reject(Error(interruption));
              if (probeSignal.aborted) onAbort();
              else
                probeSignal.addEventListener("abort", onAbort, { once: true });
            }),
          ]);
        } finally {
          probeSignal.removeEventListener("abort", onAbort);
        }
      } else await this.refresh;
      return this.request(
        path,
        options,
        authenticated,
        false,
        origin,
        probeSignal,
        interruption,
      );
    }
    let value: unknown;
    if (raw.length > 262144) throw new Error("INVALID_RESPONSE");
    try {
      value = JSON.parse(raw);
    } catch {
      // Gateways may return HTML or an empty body during an outage. Preserve
      // the HTTP failure instead of misreporting a successful API contract.
      if (response.ok) throw new Error("INVALID_RESPONSE");
    }
    if (!response.ok) {
      const code = (value as { error?: { code?: string } })?.error?.code;
      if (
        (response.status === 401 &&
          (authenticated || path === "/auth/refresh")) ||
        (response.status === 403 &&
          [
            "ACCOUNT_UNAVAILABLE",
            "USER_BLOCKED",
            "DEVICE_REVOKED",
            "AUTH_INVALID",
          ].includes(code?.toUpperCase() ?? ""))
      ) {
        // A definitively ended auth session must not leave the user trapped in
        // an unusable signed-in screen. Server-side principal checks/TTL revoke
        // any old grant independently; a new login can recover its cleanup.
        this.cancel();
        await this.io.clear();
        await this.io.native?.stop().catch(() => undefined);
        delete this.state.nativeKey;
        delete this.state.nativeProxy;
        delete this.state.session;
        delete this.state.lease;
        delete this.state.pending;
        this.state.diagnostics = [];
        this.state.account = null;
        this.state.countries = [];
        this.state.phase = "DISCONNECTED";
        this.state.error = "SIGN_IN_REQUIRED";
        await this.persist();
        await this.io.supportStore?.save(undefined);
        throw new Error("SIGN_IN_REQUIRED");
      }
      if (response.status === 429) throw new Error("RATE_LIMITED");
      throw new Error(
        typeof code === "string" && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(code)
          ? code.toUpperCase()
          : response.status >= 500
            ? "SERVICE_UNAVAILABLE"
            : "REQUEST_FAILED",
      );
    }
    return value;
  }
  private json(value: unknown): RequestInit {
    return {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    };
  }
  private acceptSession(value: unknown) {
    const session = value as Session;
    if (
      !session ||
      !UUID.test(session.session_id) ||
      typeof session.access_token !== "string" ||
      !session.access_token ||
      typeof session.refresh_token !== "string" ||
      !session.refresh_token
    )
      throw new Error("INVALID_RESPONSE");
    this.serverLeaseAbsent = false;
    this.state.session = { ...this.state.session, ...session };
  }
  private async refreshSession() {
    const session = this.state.session;
    if (!session) throw new Error("SIGN_IN_REQUIRED");
    const value = await this.request(
      "/auth/refresh",
      this.json({
        session_id: session.session_id,
        refresh_token: session.refresh_token,
      }),
      false,
    );
    this.acceptSession(value);
    await this.persist();
  }
  async requestOtp(email: string) {
    await this.requireComponent();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      throw new Error("INVALID_EMAIL");
    if (Date.now() < (this.state.otpResendAt ?? 0))
      throw new Error("OTP_COOLDOWN");
    const result = (await this.request(
      "/auth/request-otp",
      this.json({ email }),
      false,
    )) as { status?: string } | null;
    if (result?.status !== "accepted") throw new Error("INVALID_RESPONSE");
    this.state.otpEmail = email;
    this.state.otpResendAt = Date.now() + 60000;
    this.state.error = null;
    await this.persist();
  }
  async resetOtp() {
    delete this.state.otpEmail;
    await this.persist();
  }
  async login(email: string, code: string) {
    await this.requireComponent();
    if (!/^\d{6}$/.test(code)) throw new Error("INVALID_OTP");
    if (this.state.session) throw new Error("ALREADY_SIGNED_IN");
    this.state.diagnostics = [];
    this.acceptSession(
      await this.request(
        "/auth/verify-otp",
        this.json({
          email,
          code,
          installation_id: await this.io.installation(),
          platform: "CHROME_EXTENSION",
          device_name: "Chrome",
          allow_device_management: true,
        }),
        false,
      ),
    );
    this.state.error = null;
    delete this.state.otpEmail;
    if (this.deviceLimited) await this.clearLocalConnection();
    await this.persist();
    await this.refreshAccount();
  }
  async demo() {
    await this.requireComponent();
    if (this.state.session) throw new Error("ALREADY_SIGNED_IN");
    this.state.diagnostics = [];
    // Profile-local identity, not a hardware fingerprint. Logout and browser
    // restart keep the quota identity; uninstall/profile deletion may reset it.
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        "PrettyLisaVPN:chrome:demo:" + (await this.io.installation()),
      ),
    );
    const device_key = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    this.acceptSession(
      await this.request(
        "/auth/demo",
        this.json({
          platform: "CHROME_EXTENSION",
          device_key,
        }),
        false,
      ),
    );
    delete this.state.otpEmail;
    this.state.error = null;
    await this.persist();
    await this.refreshAccount();
  }
  async refreshAccount() {
    const abort = new AbortController();
    this.accountAbort = abort;
    try {
      await this.refreshAccountData(abort.signal);
    } finally {
      if (this.accountAbort === abort) this.accountAbort = undefined;
    }
  }
  private async refreshAccountData(signal: AbortSignal) {
    const request = (path: string, authenticated = true) => {
      if (signal.aborted) throw Error("REFRESH_INTERRUPTED");
      return this.request(
        path,
        {},
        authenticated,
        true,
        API,
        signal,
        "REFRESH_INTERRUPTED",
      );
    };
    const version = (await request("/version", false).catch((error) => {
      if (
        ["OPERATION_CANCELLED", "REFRESH_INTERRUPTED"].includes(
          errorCode(error),
        )
      )
        throw error;
      return null;
    })) as { application_version?: string } | null;
    this.state.backend =
      typeof version?.application_version === "string"
        ? version.application_version
        : null;
    if (this.state.session) {
      const account = (await request("/me")) as Account;
      if (
        !account ||
        !UUID.test(account.id) ||
        (account.plan === "DEMO"
          ? account.email !== null
          : typeof account.email !== "string") ||
        !["DEMO", "FREE", "PREMIUM", "PLATINUM"].includes(account.plan) ||
        (account.device_limit_reached !== undefined &&
          typeof account.device_limit_reached !== "boolean")
      )
        throw new Error("INVALID_RESPONSE");
      this.state.account = account;
      if (this.state.session.device)
        this.state.session.device.status = account.device_limit_reached
          ? "PENDING"
          : "ACTIVE";
      if (account.device_limit_reached) {
        this.state.countries = [];
        await this.persist();
        return;
      }
      // Warm the read-only recovery check alongside country loading while idle.
      // Do not delay the UI or let a stale response override a newer operation.
      if (
        !this.state.wanted &&
        !this.state.lease &&
        !this.state.pending &&
        !this.serverLeaseAbsent &&
        !this.leasePreflight
      ) {
        const epoch = this.cancelEpoch;
        const sessionId = this.state.session.session_id;
        this.leasePreflight = request("/vpn/sessions/current")
          .then((current) => {
            if (
              current === null &&
              epoch === this.cancelEpoch &&
              sessionId === this.state.session?.session_id &&
              !this.state.wanted &&
              !this.state.lease &&
              !this.state.pending
            )
              this.serverLeaseAbsent = true;
          })
          .catch(() => undefined)
          .finally(() => {
            this.leasePreflight = undefined;
          });
      }
      const countries = (await request(
        !this.state.nativeAvailable ||
          (
            this.state.selectedMethods ?? [this.state.method ?? "https_proxy"]
          ).every((id) => id === "https_proxy")
          ? "/vpn/countries?method=https_proxy"
          : "/vpn/countries",
      )) as { countries: Country[] };
      if (
        !countries ||
        !Array.isArray(countries.countries) ||
        countries.countries.some(
          (c) =>
            !/^[A-Z]{2}$/.test(c.country_code) ||
            typeof c.available !== "boolean",
        )
      )
        throw new Error("INVALID_RESPONSE");
      this.state.countries = countries.countries;
    }
    await this.persist();
  }
  private async recover(currentChecked = false) {
    if (!this.state.lease && this.state.pending) {
      const current = currentChecked
        ? null
        : await this.request("/vpn/sessions/current");
      if (current) this.state.lease = validateLease(current);
      else {
        const { key, id, country, method = "https_proxy" } = this.state.pending;
        this.serverLeaseAbsent = false;
        this.state.lease = validateLease(
          await this.request("/vpn/sessions", {
            ...this.json({ country, method, public_key: key }),
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": id,
            },
          }),
        );
      }
      delete this.state.pending;
      await this.persist();
    }
  }
  async connect(country: string) {
    delete this.state.connectionAttemptFailed;
    try {
      await this.connectRequested(country);
    } catch (error) {
      if (
        this.state.wanted &&
        !this.cancelled &&
        ![
          "PROBE_INTERRUPTED",
          "OPERATION_CANCELLED",
          "REFRESH_INTERRUPTED",
        ].includes(errorCode(error))
      ) {
        // Exhausting the requested candidates is terminal. Alarms and queued
        // proxy errors must not start the same failed attempt again forever.
        this.state.connectionAttemptFailed = true;
        await this.fail(error);
      }
      throw error;
    }
  }
  private async connectRequested(country: string) {
    this.state.uiDetached = false;
    this.state.attemptedMethods = [];
    if (this.state.cleanupSessions?.length) {
      await this.drainCleanup();
      if (this.state.cleanupSessions?.length)
        throw Error("VPN_CLEANUP_PENDING");
    }
    // Older internal callers without a selection retain the single-method path.
    const selected = this.state.selectedMethods;
    if (!selected) return this.connectSameMethod(country);
    this.requireActiveDevice();
    if (!this.state.session) throw Error("SIGN_IN_REQUIRED");
    if (!/^(AUTO|[A-Z]{2})$/.test(country)) throw Error("INVALID_COUNTRY");
    const epoch = this.cancelEpoch;
    this.cancelled = false;
    this.state.wanted = true;
    this.state.phase = "CONNECTING";
    this.state.error = null;
    await this.persist();
    this.state.nativeAvailable = (await this.io.native?.available()) ?? false;
    if (this.cancelEpoch !== epoch) return;
    let candidates = candidateMethods(
      selected,
      this.state.nativeAvailable,
      this.state.lastSuccessfulMethod,
    );
    if (this.state.automaticMethod === false)
      candidates = candidates.slice(0, 1);
    if (!candidates.length) throw Error("NATIVE_UNAVAILABLE");
    for (let index = 0; index < candidates.length; index++) {
      if (this.cancelled || !this.state.wanted) return;
      const attemptEpoch = this.cancelEpoch;
      this.state.method = candidates[index];
      this.state.attemptedMethods = [
        ...(this.state.attemptedMethods ?? []),
        candidates[index],
      ];
      await this.persist();
      if (this.cancelEpoch !== attemptEpoch) return;
      try {
        await this.connectOnce(country);
        return;
      } catch (error) {
        const code = errorCode(error);
        // Admission errors guarantee no lease was created. An ambiguous network
        // failure must instead recover the original idempotent journal and clean it.
        const rejected = [
          "VPN_METHOD_UNAVAILABLE",
          "VPN_NO_AVAILABLE_NODE",
          "VPN_NO_AVAILABLE_RELAY",
        ].includes(code);
        if (rejected && !this.state.lease) delete this.state.pending;
        if (
          this.cancelled ||
          !this.state.wanted ||
          !this.state.session ||
          index === candidates.length - 1 ||
          ![
            "NETWORK_ERROR",
            "CONNECTION_TIMEOUT",
            "VPN_SETUP_TIMEOUT",
            "VPN_ENGINE_UNAVAILABLE",
            "VPN_NODE_UNAVAILABLE",
            "NATIVE_UNAVAILABLE",
            "NATIVE_START_FAILED",
            "NATIVE_SERVICE_UNAVAILABLE",
            "VPN_METHOD_UNAVAILABLE",
            "VPN_NO_AVAILABLE_NODE",
            "VPN_NO_AVAILABLE_RELAY",
          ].includes(code)
        )
          throw error;
        const cleanupEpoch = this.cancelEpoch;
        this.state.switchingMethod = true;
        try {
          await this.withinConnectionBudget(8000, () => this.disconnect(true));
        } catch {
          // Preserve the lease/journal: a deadline is not proof of peer removal.
          throw Error("VPN_CLEANUP_PENDING");
        } finally {
          this.state.switchingMethod = false;
        }
        if (this.cancelEpoch !== cleanupEpoch + 1) return;
        if (this.state.lease || this.state.pending || this.state.error)
          throw Error("VPN_CLEANUP_PENDING");
      }
    }
  }
  private async connectSameMethod(country: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        await this.connectOnce(country);
        return;
      } catch (error) {
        if (
          country !== "AUTO" ||
          attempt >= 2 ||
          errorCode(error) !== "NETWORK_ERROR" ||
          this.state.lease?.status !== "READY" ||
          this.state.phase !== "VERIFYING" ||
          this.cancelled ||
          !this.state.wanted ||
          this.state.method?.endsWith("_relay")
        )
          throw error;
        const epoch = this.cancelEpoch;
        await this.disconnect(true);
        if (this.cancelEpoch !== epoch + 1) return;
        if (this.state.lease || this.state.pending)
          throw Error("VPN_CLEANUP_PENDING");
      }
    }
  }
  private async connectOnce(country: string) {
    // Server preparation must not consume the transport's proof budget. Both
    // stages are bounded, and the UI distinguishes preparation from probing.
    this.preparingMethod = true;
    try {
      await this.withinConnectionBudget(10000, () =>
        this.connectAttempt(country),
      );
    } finally {
      this.preparingMethod = false;
    }
    if (this.cancelled || !this.state.wanted) return;
    await this.withinConnectionBudget(10000, () => this.activate());
  }
  private async connectAttempt(country: string) {
    this.requireActiveDevice();
    if (!/^(AUTO|[A-Z]{2})$/.test(country)) throw new Error("INVALID_COUNTRY");
    if (!this.state.session) throw new Error("SIGN_IN_REQUIRED");
    if ((this.state.method ?? "https_proxy") !== "https_proxy")
      this.requireNativeBackend();
    const epoch = this.cancelEpoch;
    this.cancelled = false;
    this.state.wanted = true;
    this.state.phase = "CONNECTING";
    this.state.error = null;
    await this.persist();
    if (!this.state.lease && !this.state.pending && !this.serverLeaseAbsent) {
      const current = await this.request("/vpn/sessions/current");
      if (current) this.state.lease = validateLease(current);
      else this.serverLeaseAbsent = true;
    }
    if (this.cancelEpoch !== epoch) return;
    if (this.state.lease || this.state.pending) {
      await this.disconnect();
      // disconnect above cancels once; a second cancellation belongs to the user.
      if (this.cancelEpoch !== epoch + 1) return;
      if (this.state.lease || this.state.pending)
        throw new Error("VPN_CLEANUP_PENDING");
    }
    this.cancelled = false;
    this.state.wanted = true;
    this.state.phase = "CONNECTING";
    this.state.error = null;
    const key = btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
    );
    const method = this.state.method ?? "https_proxy";
    if (method !== "https_proxy") {
      if (
        !this.io.native ||
        !(await this.io.native.available(this.connectionBudget))
      )
        throw Error("NATIVE_UNAVAILABLE");
      if (this.cancelled) return;
      const keys = await this.io.native.keys(this.connectionBudget);
      if (this.cancelled) return;
      this.state.nativeKey = keys.privateKey;
      this.state.pending = {
        id: crypto.randomUUID(),
        key: keys.publicKey,
        country,
        method,
      };
    } else
      this.state.pending = { id: crypto.randomUUID(), key, country, method };
    await this.persist();
    // The current lease was already checked (and, if present, closed) above.
    // Preserve the recovery GET for persisted/ambiguous pending requests only.
    await this.recover(true);
    const provisioning = new AbortController();
    const deadline = setTimeout(() => provisioning.abort(), 15000);
    try {
      for (let i = 0; i < 15 && !this.cancelled; i++) {
        const lease = this.state.lease!;
        if (lease.status !== "READY")
          this.state.lease = validateLease(
            await this.request(
              "/vpn/sessions/" + lease.id,
              {},
              true,
              true,
              API,
              provisioning.signal,
              "CONNECTION_TIMEOUT",
            ),
          );
        await this.persist();
        if (this.state.lease!.status === "READY") {
          clearTimeout(deadline);
          return;
        }
        if (this.state.lease!.status !== "PROVISIONING")
          throw new Error(this.state.lease!.code ?? "VPN_ACCESS_ENDED");
        await this.pauseConnection(1000);
      }
      if (this.cancelled) return;
      throw new Error("CONNECTION_TIMEOUT");
    } finally {
      clearTimeout(deadline);
    }
  }
  private async activate() {
    const lease = this.state.lease!;
    if (this.cancelled || !this.state.wanted) return;
    if (Date.parse(lease.expires_at) <= Date.now())
      throw new Error("VPN_SESSION_EXPIRED");
    if (lease.method !== "https_proxy" && !this.state.nativeProxy) {
      if (!this.io.native) throw Error("NATIVE_UNAVAILABLE");
      this.state.nativeProxy = await this.io.native.start(
        nativeProfile(lease, this.state.nativeKey),
        this.nativeDeadline(),
        this.connectionBudget,
      );
      if (this.cancelled || !this.state.wanted) {
        await this.io.native.stop();
        delete this.state.nativeProxy;
        return;
      }
    }
    const proxy = this.currentProxy();
    if (!proxy) throw Error("UNSUPPORTED_CONFIGURATION");
    this.state.phase = "VERIFYING";
    this.state.error = null;
    await this.persist();
    this.fallbackActive = false;
    await this.io.apply(proxy, this.routing());
    await this.io.verify(proxy, this.routing());
    await this.verifyTraffic();
  }
  private async verifyTraffic() {
    const lease = this.state.lease!;
    const proxy = this.currentProxy();
    if (!proxy) throw Error("NATIVE_UNAVAILABLE");
    await this.io.verify(proxy, this.routing());
    if (this.io.foregroundPending?.()) throw Error("PROBE_INTERRUPTED");
    const abort = new AbortController();
    this.probeAbort = abort;
    // Android uses one eight-second budget, including the retry. A retry must
    // not restart the clock or keep a user waiting 24 seconds per method.
    const deadline = setTimeout(() => abort.abort("PROBE_TIMEOUT"), 8000);
    const probe = () =>
      this.request(
        "/vpn/sessions/" + lease.id + "/probe?nonce=" + crypto.randomUUID(),
        {},
        true,
        true,
        PROBE,
        abort.signal,
        "NETWORK_ERROR",
      );
    const proof = (await probe()
      .catch((error) => {
        // Retry a cold proxy's first failed transaction on the same lease.
        // Never allocate another session or skip the expected-egress proof.
        if (
          errorCode(error) !== "NETWORK_ERROR" ||
          abort.signal.aborted ||
          this.cancelled
        )
          throw error;
        return probe();
      })
      .finally(() => {
        clearTimeout(deadline);
        if (this.probeAbort === abort) this.probeAbort = undefined;
      })
      .catch((error) => {
        if (abort.signal.aborted && abort.signal.reason !== "PROBE_TIMEOUT")
          throw Error("PROBE_INTERRUPTED");
        throw error;
      })) as { verified: boolean; ip: string };
    if (
      !proof ||
      proof.verified !== true ||
      !lease.configuration!.expected_egress_ips.includes(proof.ip)
    )
      throw new Error("EGRESS_MISMATCH");
    if (this.cancelled || !this.state.wanted) return;
    const newlyConnected = !this.fallbackActive;
    this.fallbackActive = true;
    this.state.phase = "CONNECTED";
    // Enable user-authorized per-site fallback only after strict egress proof.
    // Reapplying PAC on every heartbeat would disrupt existing browser sockets.
    if (newlyConnected && this.routing().automatic_route) {
      await this.io.apply(proxy, this.routing());
      if (this.cancelled || !this.state.wanted) {
        await this.io.clear();
        return;
      }
      await this.io.verify(proxy, this.routing());
    }
    if (this.cancelled || !this.state.wanted) return;
    this.state.lastSuccessfulMethod = lease.method;
    this.state.ip = proof.ip;
    this.state.error = null;
    await this.persist();
  }
  async checkProxy() {
    if (this.state.connectionAttemptFailed) return;
    const lease = this.state.lease;
    if (!this.state.wanted || lease?.status !== "READY" || !lease.configuration)
      return;
    try {
      if (Date.parse(lease.expires_at) <= Date.now())
        throw new Error("VPN_SESSION_EXPIRED");
      await this.verifyTraffic();
    } catch (error) {
      // Disconnect can cancel an in-flight probe before its queued cleanup.
      if (this.state.wanted && errorCode(error) !== "PROBE_INTERRUPTED")
        await this.fail(error);
    }
  }
  async disconnect(preserveProtection = false) {
    this.cancel();
    if (preserveProtection) {
      this.cancelled = false;
      this.state.wanted = true;
    }
    this.state.phase = preserveProtection ? "CONNECTING" : "DISCONNECTING";
    this.state.ip = null;
    await this.persist();
    // Clear only this extension's overrides; Chrome restores the preexisting
    // system/enterprise/other-extension policy, rather than forcing DIRECT.
    // During AUTO retry keep the old proxy override fail-closed until the next
    // authenticated proxy replaces it. An explicit disconnect always clears it.
    if (!preserveProtection) await this.io.clear();
    await this.stopNative();
    try {
      await this.recover();
      if (this.state.lease) {
        const id = this.state.lease.id;
        this.state.lease = validateLease(
          await this.request("/vpn/sessions/" + id, { method: "DELETE" }),
        );
        for (
          let i = 0;
          i < (preserveProtection ? 120 : 12) &&
          this.state.lease.status !== "CLOSED" &&
          (!preserveProtection || !this.cancelled);
          i++
        ) {
          await this.pauseConnection(500);
          this.state.lease = validateLease(
            await this.request("/vpn/sessions/" + id),
          );
        }
        if (this.state.lease.status === "CLOSED") {
          delete this.state.lease;
          this.serverLeaseAbsent = true;
        }
      }
      this.state.error = this.state.lease ? "VPN_CLEANUP_PENDING" : null;
    } catch (error) {
      if (
        !this.state.lease &&
        [
          "VPN_METHOD_UNAVAILABLE",
          "VPN_NO_AVAILABLE_NODE",
          "VPN_NO_AVAILABLE_RELAY",
        ].includes(errorCode(error))
      ) {
        // Recovery replay confirmed admission was rejected for this same
        // idempotency key. There is no peer to remove or journal to retry.
        delete this.state.pending;
        this.serverLeaseAbsent = true;
        this.state.error = null;
      } else this.state.error = "VPN_CLEANUP_PENDING";
    }
    this.state.phase = preserveProtection ? "CONNECTING" : "DISCONNECTED";
    await this.persist();
  }
  async tick() {
    await this.drainCleanup();
    if (!this.state.session) return;
    if (this.deviceLimited) return;
    if (!this.state.wanted) {
      if (this.state.lease || this.state.pending) await this.disconnect();
      return;
    }
    // Preserve the failed result and fail-closed proxy until explicit retry or
    // disconnect. Do not renew an unproved lease; server/native TTLs still apply.
    if (this.state.connectionAttemptFailed) return;
    // An admission failure created no lease. A periodic heartbeat must not
    // replace its useful error with SESSION_NOT_FOUND or restart selection.
    if (
      this.state.phase === "FAILED" &&
      !this.state.lease &&
      !this.state.pending
    )
      return;
    await this.recover();
    if (!this.state.lease) throw new Error("VPN_SESSION_NOT_FOUND");
    const lease = validateLease(
      await this.request(
        "/vpn/sessions/" + this.state.lease.id + "/heartbeat",
        { method: "POST" },
      ),
    );
    this.state.lease = lease;
    await this.persist();
    if (
      lease.status !== "READY" ||
      Date.parse(lease.expires_at) <= Date.now()
    ) {
      if (lease.status !== "PROVISIONING") {
        const reconnect =
          lease.code === "VPN_HEARTBEAT_EXPIRED" && this.state.wanted;
        await this.disconnect();
        if (
          reconnect &&
          this.state.session &&
          !this.state.lease &&
          !this.state.pending
        ) {
          await this.connect(lease.country);
          return;
        }
        this.state.error = lease.code ?? "VPN_ACCESS_ENDED";
        await this.persist();
      }
      return;
    }
    if (lease.method !== "https_proxy" && this.state.nativeProxy) {
      try {
        await this.io.native!.renew(this.nativeDeadline());
      } catch {
        delete this.state.nativeProxy;
        await this.io.native!.stop();
        throw Error("NATIVE_UNAVAILABLE");
      }
    }
    // Recheck actual Chrome ownership and end-to-end egress after wake/network change.
    if (this.state.phase === "CONNECTED") await this.verifyTraffic();
    else await this.withinConnectionBudget(10000, () => this.activate());
  }
  async logout() {
    await this.disconnectLocally();
    if (this.state.session)
      this.state.cleanupSessions = [
        ...(this.state.cleanupSessions ?? []),
        {
          session: this.state.session,
          leaseId: this.state.lease?.id,
          pending: this.state.pending,
        },
      ];
    delete this.state.session;
    delete this.state.lease;
    delete this.state.pending;
    delete this.state.otpEmail;
    delete this.state.otpResendAt;
    this.state.account = null;
    this.state.countries = [];
    this.state.diagnostics = [];
    await this.persist();
    await this.io.supportStore?.save(undefined);
  }
  async disconnectLocally() {
    this.cancel();
    await this.io.clear();
    if (this.io.native?.close) this.io.native.close();
    else await this.io.native?.stop(this.connectionBudget);
    delete this.state.nativeProxy;
    delete this.state.nativeKey;
    this.state.uiDetached = true;
    this.state.phase = "DISCONNECTED";
    this.state.error = null;
    this.state.ip = null;
    await this.persist();
  }
  async drainCleanup() {
    const epoch = this.cancelEpoch;
    for (const entry of [...(this.state.cleanupSessions ?? [])]) {
      if (epoch !== this.cancelEpoch) return;
      const cleanup = new Controller({
        ...this.io,
        native: undefined,
        supportStore: undefined,
        clear: async () => {},
        save: async (value) => {
          if (epoch !== this.cancelEpoch) throw Error("OPERATION_CANCELLED");
          if (value.session) entry.session = value.session;
          entry.pending = value.pending;
          entry.leaseId = value.lease?.id;
          await this.persist();
        },
      });
      cleanup.requests = this.requests;
      cleanup.state.session = entry.session;
      cleanup.state.pending = entry.pending;
      try {
        const current = entry.leaseId
          ? await cleanup
              .request("/vpn/sessions/" + entry.leaseId)
              .catch((error) => {
                if (errorCode(error) === "VPN_SESSION_NOT_FOUND") return null;
                throw error;
              })
          : null;
        if (current) cleanup.state.lease = validateLease(current);
        await cleanup.disconnect();
        if (cleanup.state.lease || cleanup.state.pending || cleanup.state.error)
          continue;
        await cleanup.request("/auth/logout", { method: "POST" });
      } catch {
        if (epoch !== this.cancelEpoch) return;
        if (cleanup.state.session) continue;
      }
      this.state.cleanupSessions = this.state.cleanupSessions?.filter(
        (item) => item !== entry,
      );
      await this.persist();
    }
  }
  async setAutomaticMethod(value: unknown) {
    if (typeof value !== "boolean") throw Error("INVALID_REQUEST");
    if (value === (this.state.automaticMethod !== false)) return;
    this.state.automaticMethod = value;
    if (!value) {
      const selected = this.state.selectedMethods ?? allMethods;
      this.state.automaticMethods ??= [...selected];
      const usable = selected.filter(
        (id) => this.state.nativeAvailable || id === "https_proxy",
      );
      const choices = usable.length ? usable : selected;
      this.state.selectedMethods = [
        choices.includes(this.state.method!) ? this.state.method! : choices[0],
      ];
    } else {
      this.state.selectedMethods = this.state.automaticMethods ?? allMethods;
      delete this.state.automaticMethods;
    }
    await this.persist();
  }
  async devices() {
    await this.activateDevice();
    return parseDevices(await this.request("/devices"));
  }
  async activateDevice() {
    if (!this.deviceLimited) return;
    try {
      await this.request("/devices/activate", { method: "POST" });
    } catch (error) {
      if (errorCode(error) !== "DEVICE_LIMIT_REACHED") throw error;
    }
    await this.refreshAccount();
  }
  private get deviceLimited() {
    return (
      this.state.account?.device_limit_reached ??
      this.state.session?.device?.status === "PENDING"
    );
  }
  private requireActiveDevice() {
    if (this.deviceLimited) throw new Error("DEVICE_LIMIT_REACHED");
  }
  async forgetLocalSession() {
    // Local cleanup is available even if the server cannot be reached. A pending
    // device has no VPN lease and does not occupy an active slot.
    if (!this.deviceLimited) throw new Error("INVALID_REQUEST");
    await this.clearLocalConnection();
    delete this.state.session;
    this.state.account = null;
    this.state.countries = [];
    this.state.error = null;
    this.state.diagnostics = [];
    await this.persist();
    await this.io.supportStore?.save(undefined);
  }
  async revokeDevice(id: string) {
    if (!UUID.test(id)) throw new Error("INVALID_REQUEST");
    if (id === this.state.session?.device?.id && !this.deviceLimited)
      await this.disconnect();
    const result = await this.request("/devices/" + id, { method: "DELETE" });
    if (id === this.state.session?.device?.id) {
      // Confirmed revocation transfers durable cleanup to the backend. Never
      // replay this installation's old VPN journal with a new account bearer.
      await this.clearLocalConnection();
      delete this.state.session;
      this.state.account = null;
      this.state.diagnostics = [];
      await this.persist();
      await this.io.supportStore?.save(undefined);
    } else {
      await this.activateDevice();
    }
    return result;
  }
  private async clearLocalConnection() {
    await this.io.clear();
    await this.stopNative();
    delete this.state.lease;
    delete this.state.pending;
    this.state.wanted = false;
    this.state.phase = "DISCONNECTED";
    this.state.ip = null;
    this.state.error = null;
  }
  currentProxy(): ProxyConfig | undefined {
    return this.state.lease?.method === "https_proxy"
      ? this.state.lease.configuration?.proxy
      : this.state.nativeProxy;
  }
  private nativeDeadline() {
    return Math.floor(
      Math.min(Date.now() + 90000, Date.parse(this.state.lease!.expires_at)) /
        1000,
    );
  }
  private async stopNative() {
    try {
      await this.io.native?.stop(this.connectionBudget);
    } finally {
      delete this.state.nativeProxy;
      delete this.state.nativeKey;
    }
  }
  private requireNativeBackend() {
    const version = /^(\d+)\.(\d+)\.(\d+)(?:[-+]|$)/.exec(
      this.state.backend ?? "",
    );
    if (
      !version ||
      !(
        Number(version[1]) > 1 ||
        (Number(version[1]) === 1 && Number(version[2]) >= 4)
      )
    )
      throw Error("NATIVE_SERVICE_UNAVAILABLE");
  }
  async selectMethod(value: unknown) {
    if (!isMethod(value)) throw Error("INVALID_REQUEST");
    if (value !== "https_proxy") this.requireNativeBackend();
    if (this.state.wanted || this.state.lease || this.state.pending) {
      await this.disconnect();
      if (this.state.lease || this.state.pending)
        throw Error("VPN_CLEANUP_PENDING");
    }
    this.state.nativeAvailable = (await this.io.native?.available()) ?? false;
    if (value !== "https_proxy" && !this.state.nativeAvailable)
      throw Error("NATIVE_UNAVAILABLE");
    if (this.state.nativeAvailable) await this.io.installation();
    this.state.method = value;
    if (this.state.automaticMethod !== false)
      this.state.automaticMethods ??= [
        ...(this.state.selectedMethods ?? allMethods),
      ];
    this.state.selectedMethods = [value];
    await this.persist();
    await this.refreshAccount();
  }
  async selectMethods(value: unknown) {
    let selected = parseMethods(value);
    if (this.state.automaticMethod === false)
      selected = [
        selected.find((id) => !this.state.selectedMethods?.includes(id)) ??
          selected[0],
      ];
    // Saving preferences doesn't interrupt an established tunnel. They apply
    // to the next Connect; in-flight selection changes remain serialized.
    this.state.selectedMethods = selected;
    await this.persist();
  }
  private messageSession(expected: string) {
    this.requireActiveDevice();
    const session = this.state.session;
    if (
      !session ||
      session.session_id !== expected ||
      !this.state.account ||
      this.state.account.plan === "DEMO"
    )
      throw Error("SIGN_IN_REQUIRED");
    return session;
  }
  async messages(expected: string, locale: string) {
    const session = this.messageSession(expected);
    const result = await createMessagesClient(API, this.io.fetch).list(
      session.access_token,
      {
        platform: "CHROME_EXTENSION",
        app_version: this.io.appVersion!,
        locale,
        schema_version: 2,
      },
      new AbortController().signal,
    );
    this.messageSession(expected);
    return result;
  }
  async targetMessage(
    expected: string,
    id: string,
    revision: number,
    kind: "LINK" | "PRIMARY",
  ) {
    const session = this.messageSession(expected);
    if (
      !UUID.test(id) ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      !["LINK", "PRIMARY"].includes(kind)
    )
      throw Error("INVALID_REQUEST");
    await createMessagesClient(API, this.io.fetch).act!(
      session.access_token,
      { id, revision },
      kind,
      new AbortController().signal,
    );
    this.messageSession(expected);
  }
  async acknowledgeMessage(expected: string, id: string, revision: number) {
    const session = this.messageSession(expected);
    if (!UUID.test(id) || !Number.isSafeInteger(revision) || revision < 1)
      throw Error("INVALID_REQUEST");
    await createMessagesClient(API, this.io.fetch).acknowledge(
      session.access_token,
      { id, revision },
      new AbortController().signal,
    );
    this.messageSession(expected);
  }
  async billingPortal(
    language = "en",
    initialCountry: string | null = null,
    card?: string,
  ) {
    this.requireActiveDevice();
    return portalURL(
      await this.request(
        "/billing/portal",
        this.json({
          language,
          initial_country: initialCountry,
          ...(card ? { card } : {}),
        }),
      ),
    );
  }
  async billing() {
    this.requireActiveDevice();
    return parseBilling(await this.request("/billing/overview"));
  }
  diagnostics(language: string) {
    return collectDiagnostics(this.state, this.io.appVersion, language);
  }
  private supportClient() {
    this.requireActiveDevice();
    if (!this.state.account || this.state.account.plan === "DEMO")
      throw new Error("REGISTRATION_REQUIRED");
    if (!this.io.supportStore) throw new Error("SUPPORT_STORAGE_UNAVAILABLE");
    return new SupportClient(this.io.supportStore, (path, options) =>
      this.request(path, options),
    );
  }
  async supportPending() {
    const client = this.supportClient();
    const pending = await client.pending(this.state.account!.id);
    return pending
      ? { report: pending.report, imageCount: pending.images.length }
      : null;
  }
  async support(input: SupportInput) {
    const client = this.supportClient();
    return client.submit(this.state.account!.id, input, () =>
      this.diagnostics(input.language),
    );
  }
}
