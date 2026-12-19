import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeBridge, nativeProfile } from "./native";
import { proxySettings, proxyAuth, type Lease } from "./model";

function fixture() {
  let receive!: (message: unknown) => void;
  let disconnected!: () => void;
  const port = {
    onMessage: {
      addListener: (listener: typeof receive) => {
        receive = listener;
      },
    },
    onDisconnect: {
      addListener: (listener: typeof disconnected) => {
        disconnected = listener;
      },
    },
    postMessage: vi.fn<(message: Record<string, unknown>) => void>(),
    disconnect: vi.fn(() => disconnected()),
  };
  vi.stubGlobal("chrome", {
    runtime: { connectNative: vi.fn(() => port), lastError: undefined },
  });
  const bridge = new NativeBridge();
  return {
    bridge,
    port,
    reply: (message: unknown) => receive(message),
    disconnect: () => disconnected(),
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("native messaging boundary", () => {
  it("reuses older hosts with the original handshake", async () => {
    const { bridge, port, reply } = fixture();
    port.postMessage.mockImplementation((message) =>
      reply({
        id: message.id,
        status: message.action === "hello_v2" ? "INVALID_REQUEST" : "OK",
        version: "1.1.2",
      }),
    );
    expect(await bridge.available()).toBe(true);
    expect(port.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "hello" }),
    );
  });
  it.each([
    "0.13.2",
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
  ])("accepts compatible host %s", async (version) => {
    const { bridge, port, reply } = fixture();
    port.postMessage.mockImplementation((message) =>
      reply({ id: message.id, status: "OK", version }),
    );
    expect(await bridge.available()).toBe(true);
  });
  it.each([
    [
      { protocol_version: 2, version: "1.2.0", component_version: "1.9.9" },
      true,
    ],
    [{ protocol_version: 3, version: "1.2.0" }, false],
    [{ protocol_version: "2", version: "1.2.0" }, false],
    [{ version: "9.0.0" }, false],
  ] as const)("checks the handshake %j", async (handshake, expected) => {
    const { bridge, port, reply } = fixture();
    port.postMessage.mockImplementation((message) =>
      reply({ id: message.id, status: "OK", ...handshake }),
    );
    expect(await bridge.available()).toBe(expected);
  });
  it("closes timed out hosts and rejects every outstanding command", async () => {
    vi.useFakeTimers();
    const { bridge, port } = fixture();
    const available = bridge.available();
    const keys = expect(bridge.keys()).rejects.toThrow("NATIVE_UNAVAILABLE");
    await vi.advanceTimersByTimeAsync(10000);
    expect(await available).toBe(false);
    await keys;
    expect(port.disconnect).toHaveBeenCalledTimes(2);
  });
  it("uses the app component when a stale per-user host shadows its primary registration", async () => {
    const { bridge, port, reply } = fixture();
    vi.mocked(chrome.runtime.connectNative).mockImplementation((host) => {
      if (host === "com.prettylisavpn.chrome")
        throw Error("Missing legacy executable");
      return port as unknown as chrome.runtime.Port;
    });
    port.postMessage.mockImplementation((message) =>
      reply({ id: message.id, status: "OK", version: "1.2.0" }),
    );
    expect(await bridge.available()).toBe(true);
    expect(chrome.runtime.connectNative).toHaveBeenLastCalledWith(
      "com.prettylisavpn.connect",
    );
  });
  it("rejects proxy responses that could send credentials to a non-loopback server", async () => {
    const { bridge, port, reply } = fixture();
    port.postMessage.mockImplementation((message) =>
      reply({
        id: message.id,
        status: "RUNNING",
        proxy: {
          scheme: "http",
          host: "8.8.8.8",
          port: 45678,
          username: "a".repeat(32),
          password: "b".repeat(64),
        },
      }),
    );
    await expect(bridge.start({}, 123)).rejects.toThrow("NATIVE_START_FAILED");
  });
  it("does not replace an unavailable durable installation identity", async () => {
    const { bridge, port, reply } = fixture();
    port.postMessage.mockImplementation((message) =>
      reply({ id: message.id, status: "NATIVE_IDENTITY_UNAVAILABLE" }),
    );
    await expect(
      bridge.identity("11111111-1111-4111-8111-111111111111"),
    ).rejects.toThrow("NATIVE_IDENTITY_UNAVAILABLE");
  });
  it("keeps native PAC fail-closed and authenticates only its exact loopback realm", () => {
    const proxy = {
      scheme: "http" as const,
      host: "127.0.0.1",
      port: 45678,
      username: "a".repeat(32),
      password: "b".repeat(64),
    };
    const pac = proxySettings(proxy, {
      mode: "all",
      domains: [],
      automatic_route: false,
    });
    expect(pac.pacScript!.data).toContain("PROXY 127.0.0.1:45678");
    expect(pac.pacScript!.data).not.toContain("PROXY 127.0.0.1:45678; DIRECT");
    const challenge = {
      isProxy: true,
      challenger: { host: "127.0.0.1", port: 45678 },
      realm: "proxy",
    };
    expect(proxyAuth(challenge, proxy)).toBe(true);
    expect(proxyAuth({ ...challenge, isProxy: false }, proxy)).toBe(false);
    expect(
      proxyAuth(
        { ...challenge, challenger: { ...challenge.challenger, port: 45679 } },
        proxy,
      ),
    ).toBe(false);
    expect(proxyAuth({ ...challenge, realm: "PrettyLisaVPN" }, proxy)).toBe(
      false,
    );
  });
  it("rejects a managed profile for another lease and arbitrary routing overrides", () => {
    const lease = {
      id: "11111111-1111-4111-8111-111111111111",
      country: "NL",
      status: "READY",
      code: null,
      expires_at: new Date(Date.now() + 60000).toISOString(),
      method: "vless_reality_relay",
      configuration: {
        expected_egress_ips: ["8.8.8.8"],
        engine_profile: {
          version: 1,
          session: "another",
          country: "NL",
          method: "VLESS_REALITY",
        },
      },
    } as Lease;
    expect(() => nativeProfile(lease)).toThrow("UNSUPPORTED_CONFIGURATION");
    lease.configuration!.engine_profile!.session = lease.id;
    expect(nativeProfile(lease).method).toBe("VLESS_REALITY");
    lease.configuration!.engine_profile!.routing = { automatic_route: true };
    expect(() => nativeProfile(lease)).toThrow("UNSUPPORTED_CONFIGURATION");
  });
});

it("aborts native startup with the shared connection deadline and closes the host", async () => {
  const { bridge, port } = fixture();
  const abort = new AbortController();
  const outcome = expect(bridge.start({}, 123, abort.signal)).rejects.toThrow(
    "NATIVE_UNAVAILABLE",
  );
  abort.abort();
  await outcome;
  expect(port.disconnect).toHaveBeenCalledOnce();
});
