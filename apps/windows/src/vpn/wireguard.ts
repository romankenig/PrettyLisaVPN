import { invoke } from "@tauri-apps/api/core";
import type { HttpTransport } from "../native/http";
import type { ConnectionAdapter } from "./protocol";
import { createSessionAdapter } from "./sessionAdapter";
import type { ProbeObserver, VpnDiagnosticJournal } from "./diagnostics";
import { verifyNativeTunnel } from "./nativeProbe";
import {
  getDeviceTrafficSelection,
  routingPolicy,
  type RoutingPolicy,
} from "./traffic";

interface Configuration {
  address: string;
  server_public_key: string;
  endpoint: string;
  mtu: number;
  dns: string[];
  allowed_ips: string[];
}
export interface WireGuardNative {
  prepare(fullTrafficOnly?: boolean): Promise<string>;
  start(
    configuration: Configuration,
    context: { id: string; country: string },
  ): Promise<void>;
  stop(): Promise<void>;
  verify(
    address: string,
    id: string,
    token: string,
    observe?: ProbeObserver,
  ): Promise<boolean>;
  isUp(): Promise<boolean>;
}
let routing: RoutingPolicy = { mode: "all", domains: [] };
export const wireGuardNative: WireGuardNative = {
  prepare: (fullTrafficOnly = false) => {
    routing = routingPolicy(
      getDeviceTrafficSelection().current(),
      fullTrafficOnly,
    );
    return invoke("wg_prepare");
  },
  start: ({ address, server_public_key, endpoint, mtu }, context) =>
    invoke("wg_start_routed", {
      configuration: { address, server_public_key, endpoint, mtu },
      sessionId: context.id,
      country: context.country,
      routing,
    }),
  stop: () => invoke("wg_stop"),
  verify: (_address, sessionId, accessToken, observe) =>
    verifyNativeTunnel(sessionId, accessToken, observe),
  isUp: () => invoke<boolean>("engine_is_up"),
};
export function createWireGuardAdapter(options: {
  recovery?: { confirmed: boolean };
  baseUrl: string;
  transport: HttpTransport;
  bearer: () => Promise<string>;
  lost: (code?: string) => void;
  fullTrafficOnly?: () => boolean;
  native?: WireGuardNative;
  viaRelay?: boolean;
  journal?: VpnDiagnosticJournal;
}): ConnectionAdapter {
  const native = options.native ?? wireGuardNative;
  const method = options.viaRelay ? "wireguard_relay" : "wireguard";
  const name = options.viaRelay ? "WireGuard+" : "WireGuard";
  return createSessionAdapter<Configuration>({
    ...options,
    method,
    name,
    path: "/vpn/wireguard/sessions",
    native: {
      ...native,
      verify: (configuration, id, token, observe) =>
        native.verify(configuration.address, id, token, observe),
    },
    validate: () => {},
    details: (configuration) => ({
      protocol: name,
      transport: "UDP",
      server: configuration.endpoint,
      encryption: "ChaCha20-Poly1305",
      obfuscation: "none",
      mtu: 1280, // The managed WireGuard core and its TUN both use this MTU.
      dns: configuration.dns,
      clientAddress: configuration.address,
      allowedIps: configuration.allowed_ips,
      serverPublicKey: configuration.server_public_key,
      keepalive: 25,
    }),
  });
}
