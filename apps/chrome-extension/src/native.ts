import { UUID, type ProxyConfig, type Lease } from "./model";
import { engines } from "./methods";

export interface NativePort {
  close?(): void;
  available(signal?: AbortSignal): Promise<boolean>;
  identity(seed: string): Promise<string>;
  keys(
    signal?: AbortSignal,
  ): Promise<{ publicKey: string; privateKey: string }>;
  start(
    profile: Record<string, unknown>,
    deadline: number,
    signal?: AbortSignal,
  ): Promise<ProxyConfig>;
  renew(deadline: number): Promise<void>;
  stop(signal?: AbortSignal): Promise<void>;
}
const keyPattern = /^[A-Za-z0-9+/]{43}=$/;
export function nativeProfile(
  lease: Lease,
  privateKey?: string,
): Record<string, unknown> {
  const config = lease.configuration;
  const base = lease.method.replace(/_relay$/, "") as keyof typeof engines;
  if (!config || !engines[base]) throw Error("UNSUPPORTED_CONFIGURATION");
  if (base !== "wireguard") {
    const profile = config.engine_profile;
    if (
      !profile ||
      profile.version !== 1 ||
      profile.session !== lease.id ||
      profile.country !== lease.country ||
      profile.method !== engines[base] ||
      profile.routing !== undefined
    )
      throw Error("UNSUPPORTED_CONFIGURATION");
    return profile;
  }
  const endpoint =
    typeof config.endpoint === "string" &&
    /^(\d{1,3}(?:\.\d{1,3}){3}):([0-9]{1,5})$/.exec(config.endpoint);
  if (
    !endpoint ||
    !privateKey ||
    !keyPattern.test(privateKey) ||
    !keyPattern.test(config.server_public_key ?? "") ||
    typeof config.address !== "string"
  )
    throw Error("UNSUPPORTED_CONFIGURATION");
  return {
    version: 1,
    session: lease.id,
    country: lease.country,
    method: "WIREGUARD",
    server: endpoint[1],
    port: Number(endpoint[2]),
    secret: privateKey,
    public_key: config.server_public_key,
    address: config.address,
  };
}
// The connected Native Messaging port keeps MV3 alive. Host death rejects all
// outstanding commands; its watchdog/EOF closes the loopback listener.
export class NativeBridge implements NativePort {
  close() {
    this.reset();
  }
  private port?: chrome.runtime.Port;
  private hostName = "com.prettylisavpn.chrome";
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve(value: Record<string, unknown>): void;
      reject(error: Error): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private reset() {
    const port = this.port;
    this.port = undefined;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(Error("NATIVE_UNAVAILABLE"));
    }
    this.pending.clear();
    port?.disconnect();
  }
  private request(
    action: string,
    data: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (signal?.aborted) return Promise.reject(Error("CONNECTION_TIMEOUT"));
    if (!this.port) {
      this.port = chrome.runtime.connectNative(this.hostName);
      const port = this.port;
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (this.port === port) this.reset();
      });
      port.onMessage.addListener((message: Record<string, unknown>) => {
        if (
          !message ||
          !Number.isSafeInteger(message.id) ||
          typeof message.status !== "string"
        ) {
          this.reset();
          return;
        }
        const item = this.pending.get(message.id as number);
        if (!item) {
          this.reset();
          return;
        }
        this.pending.delete(message.id as number);
        clearTimeout(item.timer);
        item.resolve(message);
      });
    }
    const id = ++this.sequence;
    const abort = () => this.reset();
    signal?.addEventListener("abort", abort, { once: true });
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      this.pending.set(id, {
        resolve,
        reject,
        timer: setTimeout(
          () => this.reset(),
          action === "hello" || action === "hello_v2" ? 3000 : 10000,
        ),
      });
      try {
        this.port!.postMessage({ id, action, ...data });
      } catch {
        this.reset();
      }
    }).finally(() => signal?.removeEventListener("abort", abort));
  }
  async available(signal?: AbortSignal) {
    // A legacy per-user registration can shadow the app's newer system host.
    // The app alias gives discovery an independent, explicitly allowed path.
    for (const host of new Set([
      this.hostName,
      "com.prettylisavpn.connect",
      "com.prettylisavpn.chrome",
    ])) {
      if (signal?.aborted) return false;
      if (host !== this.hostName) {
        this.reset();
        this.hostName = host;
      }
      try {
        let result = await this.request("hello_v2", {}, signal);
        // Earlier hosts reject unknown actions without closing the port.
        if (result.status === "INVALID_REQUEST")
          result = await this.request("hello", {}, signal);
        // Pre-protocol hosts report the build number in version. Only use
        // their historical allowlist when no explicit protocol was sent.
        if (
          result.status === "OK" &&
          (result.protocol_version !== undefined
            ? result.protocol_version === 2
            : typeof result.version === "string" &&
              [
                "0.10.0",
                "0.10.1",
                "0.10.2",
                "0.11.0",
                "0.11.1",
                "0.12.0",
                "0.13.0",
                "0.13.1",
                "0.13.2",
                "0.14.0",
                "0.14.1",
                "1.0.0",
                "1.0.1",
                "1.1.0",
                "1.1.1",
                "1.1.2",
                "1.2.0",
                "1.3.0",
                "1.3.1",
                "1.3.2",
                "1.3.3",
                "1.4.0",
                "1.5.0",
                "1.5.1",
                "1.5.2",
                "1.5.3",
              ].includes(result.version))
        )
          return true;
      } catch {
        /* Try the other official registration; never an arbitrary host. */
      }
      this.reset();
    }
    return false;
  }
  async identity(seed: string) {
    const result = await this.request("identity", { seed });
    if (
      result.status !== "OK" ||
      typeof result.installation !== "string" ||
      !UUID.test(result.installation)
    )
      throw Error("NATIVE_IDENTITY_UNAVAILABLE");
    return result.installation;
  }
  async keys(signal?: AbortSignal) {
    const result = await this.request("keys", {}, signal);
    if (
      result.status !== "OK" ||
      typeof result.public_key !== "string" ||
      typeof result.private_key !== "string" ||
      !keyPattern.test(result.public_key) ||
      !keyPattern.test(result.private_key)
    )
      throw Error("NATIVE_KEY_FAILED");
    return { publicKey: result.public_key, privateKey: result.private_key };
  }
  async start(
    profile: Record<string, unknown>,
    deadline: number,
    signal?: AbortSignal,
  ) {
    const result = await this.request("start", { profile, deadline }, signal);
    const proxy = result.proxy as ProxyConfig | undefined;
    if (
      result.status !== "RUNNING" ||
      !proxy ||
      proxy.scheme !== "http" ||
      proxy.host !== "127.0.0.1" ||
      !Number.isInteger(proxy.port) ||
      proxy.port < 1024 ||
      proxy.port > 65535 ||
      !/^[a-f0-9]{32}$/.test(proxy.username) ||
      !/^[a-f0-9]{64}$/.test(proxy.password)
    )
      throw Error("NATIVE_START_FAILED");
    return proxy;
  }
  async renew(deadline: number) {
    if ((await this.request("renew", { deadline })).status !== "RUNNING")
      throw Error("NATIVE_UNAVAILABLE");
  }
  async stop(signal?: AbortSignal) {
    if (!this.port) return;
    try {
      if ((await this.request("stop", {}, signal)).status !== "DOWN")
        throw Error("NATIVE_STOP_FAILED");
    } finally {
      this.reset();
    }
  }
}
