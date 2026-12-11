import { isMethod, type Method } from "./methods";
import { target } from "./deployment";
import { apiOrigins } from "../../../packages/client-routing/apiFailover";
import type {
  RoutingPolicy,
  TrafficSelection,
} from "../../../packages/client-routing/traffic";
export const API = target.api;
export const PROBE = target.website;
const controlHosts = apiOrigins(API).map((origin) => new URL(origin).hostname);
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface Account {
  id: string;
  email: string | null;
  plan: "DEMO" | "FREE" | "PREMIUM" | "PLATINUM";
  active_device_count: number;
  device_limit_reached?: boolean;
  entitlements?: {
    free_seconds_remaining?: number | null;
    free_seconds_usable?: number | null;
    free_running_sessions?: number | null;
    quota_observed_at?: string | null;
  };
}
export interface Country {
  country_code: string;
  available: boolean;
  quality: number;
}
export interface Device {
  id: string;
  device_name: string;
  status: string;
  is_current: boolean;
  created_at: string;
  last_login_at: string | null;
}
export interface ProxyConfig {
  scheme: "https" | "http";
  host: string;
  port: number;
  username: string;
  password: string;
}
export interface Lease {
  id: string;
  status: "PROVISIONING" | "READY" | "REVOKING" | "CLOSED";
  code: string | null;
  country: string;
  method: Method;
  expires_at: string;
  configuration?: {
    proxy?: ProxyConfig;
    engine_profile?: Record<string, unknown>;
    endpoint?: string;
    address?: string;
    server_public_key?: string;
    expected_egress_ips: string[];
    scope?: "browser";
    dns?: "remote" | string[];
    ipv6?: "blocked";
  };
}
export interface Session {
  access_token: string;
  refresh_token: string;
  session_id: string;
  device?: { id: string; status?: string };
  user?: { id: string };
}
export type Phase =
  | "DISCONNECTED"
  | "CONNECTING"
  | "VERIFYING"
  | "CONNECTED"
  | "DISCONNECTING"
  | "FAILED";
export interface Snapshot {
  messageSession?: string;
  switchingMethod?: boolean;
  preparingMethod?: boolean;
  automaticMethod?: boolean;
  attemptedMethods?: Method[];
  selectedMethods?: Method[];
  method?: Method;
  nativeAvailable?: boolean;
  traffic?: TrafficSelection;
  phase: Phase;
  error: string | null;
  signedIn: boolean;
  deviceLimitReached?: boolean;
  otpEmail: string | null;
  otpResendAt?: number;
  account: Account | null;
  countries: Country[];
  backend: string | null;
  ip: string | null;
  country: string | null;
  expires: string | null;
  cleanupPending: boolean;
}
function proxyHost(host: string, expected: string[] | undefined): boolean {
  if (/^proxy-[a-z0-9-]+\.prettylisavpn\.com$/.test(host)) return true;
  const parts = host.split(".");
  if (
    parts.length !== 4 ||
    parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)
  )
    return false;
  const [a, b, c] = parts.map(Number);
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
    return false;
  // A literal must be the API's own advertised public exit, never an arbitrary
  // local proxy. Chrome still verifies public CA trust and the exact IP SAN.
  return Array.isArray(expected) && expected.includes(host);
}
export function validateLease(value: unknown): Lease {
  const row = value as Lease;
  if (
    !row ||
    !UUID.test(row.id) ||
    !isMethod(row.method) ||
    !["PROVISIONING", "READY", "REVOKING", "CLOSED"].includes(row.status) ||
    !Number.isFinite(Date.parse(row.expires_at))
  )
    throw new Error("INVALID_RESPONSE");
  if (row.status === "READY" && row.method !== "https_proxy") {
    const ips = row.configuration?.expected_egress_ips;
    if (
      !Array.isArray(ips) ||
      !ips.length ||
      ips.some(
        (ip) => typeof ip !== "string" || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip),
      )
    )
      throw Error("UNSUPPORTED_CONFIGURATION");
  }
  if (row.status === "READY" && row.method === "https_proxy") {
    const config = row.configuration,
      proxy = config?.proxy;
    if (
      !proxy ||
      proxy.scheme !== "https" ||
      typeof proxy.host !== "string" ||
      !proxyHost(proxy.host, config?.expected_egress_ips) ||
      !Number.isInteger(proxy.port) ||
      proxy.port < 40000 ||
      proxy.port > 49899 ||
      proxy.username !== row.id ||
      !UUID.test(proxy.password) ||
      config?.scope !== "browser" ||
      config.dns !== "remote" ||
      config.ipv6 !== "blocked" ||
      !Array.isArray(config.expected_egress_ips) ||
      config.expected_egress_ips.length === 0 ||
      config.expected_egress_ips.some(
        (ip) => !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip),
      )
    )
      throw new Error("UNSUPPORTED_CONFIGURATION");
  }
  return row;
}
export function proxySettings(
  proxy: ProxyConfig,
  routing?: RoutingPolicy,
): chrome.proxy.ProxyConfig {
  if (routing) {
    const encrypted = `${proxy.scheme === "http" ? "PROXY" : "HTTPS"} ${proxy.host}:${proxy.port}`;
    const vpn = encrypted + (routing.automatic_route ? "; DIRECT" : "");
    const direct = "DIRECT" + (routing.automatic_route ? `; ${encrypted}` : "");
    // The browser owns retry eligibility and timeouts. Never reload a tab,
    // replay a POST or record requests through webRequest/content scripts.
    const data = `function FindProxyForURL(url, host) {
      host = host.toLowerCase().replace(/\\.$/, "");
      if (host === "ipwho.is" || host === "ipinfo.io") return "DIRECT";
      if (${JSON.stringify(controlHosts)}.indexOf(host) >= 0) return "DIRECT";
      if (host === ${JSON.stringify(new URL(PROBE).hostname)} || host === "ifconfig.me" || dnsDomainIs(host, ".ifconfig.me")) return ${JSON.stringify(encrypted)};
      var domains = ${JSON.stringify(routing.domains)};
      var networks = ${JSON.stringify(routing.ipv4_cidrs ?? [])};
      var selected = false;
      for (var i = 0; i < domains.length; i++) {
        var mask = domains[i];
        if (mask.indexOf("*.") === 0 ? host.length > mask.length - 1 && dnsDomainIs(host, mask.substring(1)) : host === mask) selected = true;
      }
      if (/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/.test(host)) {
        for (var j = 0; j < networks.length; j++) {
          var range = networks[j].split("/"), bits = Number(range[1]);
          var maskValue = (0xffffffff << (32 - bits)) >>> 0;
          var maskText = [(maskValue >>> 24), (maskValue >>> 16) & 255, (maskValue >>> 8) & 255, maskValue & 255].join(".");
          if (isInNet(host, range[0], maskText)) selected = true;
        }
      }
      var mode = ${JSON.stringify(routing.mode)};
      return mode === "all" || (mode === "include" ? selected : !selected) ? ${JSON.stringify(vpn)} : ${JSON.stringify(direct)};
    }`;
    return { mode: "pac_script", pacScript: { data, mandatory: true } };
  }
  return {
    mode: "fixed_servers",
    rules: {
      singleProxy: { scheme: proxy.scheme, host: proxy.host, port: proxy.port },
      bypassList: ["<-loopback>", ...controlHosts],
    },
  };
}
export function controlsProxy(
  details: chrome.types.ChromeSettingGetResult<chrome.proxy.ProxyConfig>,
  proxy: ProxyConfig,
  routing?: RoutingPolicy,
): boolean {
  const value = details.value as chrome.proxy.ProxyConfig;
  if (routing) {
    const expected = proxySettings(proxy, routing);
    return (
      details.levelOfControl === "controlled_by_this_extension" &&
      value.mode === "pac_script" &&
      value.pacScript?.mandatory === true &&
      value.pacScript.data === expected.pacScript?.data
    );
  }
  const actual = value?.rules?.singleProxy;
  return (
    details.levelOfControl === "controlled_by_this_extension" &&
    value.mode === "fixed_servers" &&
    actual?.scheme === proxy.scheme &&
    actual.host === proxy.host &&
    actual.port === proxy.port &&
    value.rules?.bypassList?.join() === ["<-loopback>", ...controlHosts].join()
  );
}
export function proxyAuth(
  details: Pick<
    chrome.webRequest.OnAuthRequiredDetails,
    "isProxy" | "challenger" | "realm"
  >,
  proxy?: ProxyConfig,
): boolean {
  return Boolean(
    proxy &&
    details.isProxy &&
    details.challenger.host.toLowerCase() === proxy.host &&
    details.challenger.port === proxy.port &&
    details.realm === (proxy.scheme === "http" ? "proxy" : "PrettyLisaVPN"),
  );
}
export function errorCode(error: unknown): string {
  const value = error instanceof Error ? error.message : "REQUEST_FAILED";
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(value) ? value : "REQUEST_FAILED";
}
