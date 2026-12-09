import { afterEach, expect, it, vi } from "vitest";
import { createWireGuardAdapter, type WireGuardNative } from "../vpn/wireguard";
import { createVpnConnectionManager } from "../vpn/connection";
import { createAuthenticationSession } from "../auth/session";
import { createTestCredentialStorage } from "./fakes";
import { createVpnDiagnosticJournal } from "../vpn/diagnostics";

afterEach(() => vi.useRealTimers());
it("retries a transient cleanup transport failure before starting another method", async () => {
  const direct = setup(),
    relay = setup(true);
  vi.mocked(direct.native.verify).mockResolvedValue(false);
  const original = direct.transport.getMockImplementation()!;
  let deletes = 0;
  direct.transport.mockImplementation(async (input, init) => {
    if (init?.method === "DELETE" && ++deletes === 1)
      throw new TypeError("network handover");
    return original(input, init);
  });
  const manager = createVpnConnectionManager([direct.adapter, relay.adapter]);
  const connecting = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(12_000);
  await connecting;
  expect(deletes).toBe(2);
  expect(direct.row.status).toBe("CLOSED");
  expect(manager.current().phase).toBe("CONNECTED");
  await manager.disconnect("");
});

it("keeps fallback fenced until remote cleanup confirms, including on retry", async () => {
  const direct = setup(),
    relay = setup(true);
  vi.mocked(direct.native.verify).mockResolvedValue(false);
  const original = direct.transport.getMockImplementation()!;
  direct.transport.mockImplementation(async (input, init) => {
    if (init?.method === "DELETE") return Response.json({}, { status: 503 });
    return original(input, init);
  });
  const manager = createVpnConnectionManager([direct.adapter, relay.adapter]);
  const connecting = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(70_000);
  await connecting;
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    failure_code: "CLEANUP_FAILED",
    tunnel: "UNAVAILABLE",
  });
  expect(relay.native.start).not.toHaveBeenCalled();
  direct.transport.mockImplementation(original);
  await manager.disconnect("");
  expect(manager.current().phase).toBe("DISCONNECTED");
});
const selection = { mode: "COUNTRY", country_code: "DE" } as const;
function setup(viaRelay = false, recovery?: { confirmed: boolean }) {
  vi.useFakeTimers();
  const row = {
    id: crypto.randomUUID(),
    status: "PROVISIONING",
    country: "DE",
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    heartbeat_seconds: 30,
    configuration: {
      address: "10.88.1.2/32",
      server_public_key: "public",
      endpoint: "5.181.49.183:51820",
      mtu: 1380,
      dns: ["1.1.1.1"],
      allowed_ips: ["0.0.0.0/0", "::/0"],
    },
  };
  let allocated = false;
  const requests: { method: string; url: string; body?: string }[] = [];
  const transport = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET",
        url = String(input);
      requests.push({ method, url, body: init?.body as string | undefined });
      expect(init?.headers).toMatchObject({ Authorization: "Bearer current" });
      if (method === "POST" && url.endsWith("/sessions")) allocated = true;
      if (method === "DELETE") row.status = "CLOSED";
      if (
        method === "GET" &&
        !url.endsWith("/current") &&
        row.status === "PROVISIONING"
      )
        row.status = "READY";
      return Response.json(allocated ? row : null);
    },
  );
  const native: WireGuardNative = {
    prepare: vi.fn(async () => "public-key"),
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    verify: vi.fn(async () => true),
    isUp: vi.fn(async () => true),
  };
  const lost = vi.fn();
  const journal = createVpnDiagnosticJournal();
  journal.setOwner("test-account");
  const adapter = createWireGuardAdapter({
    recovery,
    journal,
    baseUrl: "https://api.prettylisavpn.com",
    transport,
    native,
    bearer: async () => "current",
    lost,
    viaRelay,
  });
  return { adapter, native, requests, row, lost, transport, journal };
}
it("retains the failed session and native stage after confirmed cleanup", async () => {
  const { adapter, native, row, journal, lost } = setup(true);
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.verify).mockImplementation(
    async (_a, _id, _token, observe) => {
      observe?.({
        stage: "DNS",
        outcome: "FAILURE",
        code: "VPN_DNS_TIMEOUT",
        duration_ms: 2000,
        timeout_ms: 2000,
        http_status_class: null,
      });
      throw "VPN_DNS_TIMEOUT";
    },
  );
  await vi.advanceTimersByTimeAsync(60000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_DNS_TIMEOUT");
  await adapter.disconnect();
  expect(row.status).toBe("CLOSED");
  expect(journal.current().last_failure).toMatchObject({
    session_id: row.id,
    method: "wireguard_relay",
    code: "VPN_DNS_TIMEOUT",
    consecutive_failures: 2,
  });
  expect(journal.current().events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        stage: "DNS",
        code: "VPN_DNS_TIMEOUT",
        timeout_ms: 2000,
      }),
      expect.objectContaining({
        stage: "CLEANUP_REMOTE",
        outcome: "SUCCESS",
        session_id: row.id,
      }),
    ]),
  );
  expect(JSON.stringify(journal.current())).not.toMatch(
    /public-key|5\.181\.49\.183|private|Bearer/,
  );
});
it("falls back through the actual relay adapter only after direct cleanup", async () => {
  const direct = setup(),
    relay = setup(true);
  vi.mocked(direct.native.verify).mockResolvedValue(false);
  relay.row.configuration.endpoint = "45.153.68.12:20000";
  const manager = createVpnConnectionManager([direct.adapter, relay.adapter]);
  const progress: string[] = [];
  manager.subscribe(() => {
    progress.push(JSON.stringify(manager.current()));
  });
  const connecting = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(8000);
  await connecting;
  expect(direct.row.status).toBe("CLOSED");
  expect(manager.current().phase).toBe("CONNECTED");
  expect(relay.native.start).toHaveBeenCalledWith(relay.row.configuration, {
    id: relay.row.id,
    country: relay.row.country,
  });
  expect(
    JSON.parse(
      relay.requests.find((request) => request.method === "POST")!.body!,
    ).method,
  ).toBe("wireguard_relay");
  expect(progress.some((state) => state.includes("WireGuard+"))).toBe(true);
  await manager.disconnect("");
});
it("publishes real session only after native tunnel-bound proof and releases it", async () => {
  const { adapter, native, requests, row } = setup();
  const manager = createVpnConnectionManager([adapter]);
  const connecting = manager.connect("not-used-stale-token", selection);
  expect(manager.current().phase).toBe("CONNECTING");
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  expect(manager.current()).toMatchObject({
    phase: "CONNECTED",
    session: {
      sessionId: row.id,
      countryCode: "DE",
      expiresAt: row.expires_at,
    },
  });
  expect(native.verify).toHaveBeenCalledWith(
    "10.88.1.2/32",
    row.id,
    "current",
    expect.any(Function),
  );
  expect(requests.find((item) => item.method === "POST")?.body).not.toContain(
    "private",
  );
  await manager.disconnect("");
  expect(requests.some((item) => item.method === "DELETE")).toBe(true);
  expect(manager.current().phase).toBe("DISCONNECTED");
});
it("never claims connection on failed egress verification", async () => {
  const { adapter, native, requests } = setup();
  vi.mocked(native.verify).mockResolvedValue(false);
  const manager = createVpnConnectionManager([adapter]);
  const connecting = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(5000);
  await connecting;
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    failure_code: "VPN_EGRESS_MISMATCH",
  });
  expect(requests.some((item) => item.method === "DELETE")).toBe(true);
});
it("stops on server revocation or a lost native service", async () => {
  const { adapter, native, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.isUp).mockResolvedValue(false);
  await vi.advanceTimersByTimeAsync(30000);
  expect(lost).toHaveBeenCalledOnce();
  await adapter.disconnect();
});
it("does not reserve remote access when an existing VPN conflicts", async () => {
  const { adapter, native, requests } = setup();
  vi.mocked(native.prepare).mockRejectedValue("VPN_CONFLICT");
  const manager = createVpnConnectionManager([adapter]);
  await manager.connect("", selection);
  expect(requests.every((request) => request.method === "GET")).toBe(true);
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    failure_code: "VPN_CONFLICT",
  });
});
it("revokes the remote grant even when stopping the native service fails", async () => {
  const { adapter, native, row, requests } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.stop).mockRejectedValueOnce(new Error("VPN_CLEANUP_FAILED"));
  await expect(adapter.disconnect()).rejects.toThrow("VPN_CLEANUP_FAILED");
  expect(row.status).toBe("CLOSED");
  expect(
    requests.filter((request) => request.method === "DELETE"),
  ).toHaveLength(1);
  await adapter.disconnect();
  expect(
    requests.filter((request) => request.method === "DELETE"),
  ).toHaveLength(1);
});
it("cleans an abandoned device grant on startup once and leaves a new connection alone", async () => {
  const { adapter, row, requests } = setup();
  const previous = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await previous;
  const manager = createVpnConnectionManager([adapter]);
  manager.setOwner?.("owner");
  await Promise.resolve();
  await Promise.resolve();
  await manager.reconcile("");
  expect(row.status).toBe("CLOSED");
  const count = requests.length;
  await manager.reconcile("");
  expect(requests).toHaveLength(count);
});
it("serializes refresh and retains its recovery credential after a network failure", async () => {
  const storage = createTestCredentialStorage();
  const session = createAuthenticationSession(storage);
  await session.establish({
    accessToken: "old",
    accessTokenExpiresIn: 0,
    refreshToken: "one-use",
    refreshTokenExpiresAt: "2030-01-01T00:00:00Z",
    sessionId: "session",
    userId: "user",
    deviceId: "device",
    plan: "FREE",
  });
  const api = {
    refresh: vi.fn(async () => {
      expect((await storage.retrieve())?.rotationId).toBeTruthy();
      throw new Error("timeout");
    }),
    me: vi.fn(),
  };
  const results = await Promise.allSettled([
    session.bearer(api),
    session.bearer(api),
  ]);
  expect(results.every((value) => value.status === "rejected")).toBe(true);
  expect(api.refresh).toHaveBeenCalledOnce();
  expect((await storage.retrieve())?.refreshToken).toBe("one-use");
  expect(session.current()?.userId).toBe("user");
});

it("does not cancel method fallback when a slow initial verification overlaps a heartbeat failure", async () => {
  const direct = setup(),
    relay = setup(true);
  vi.mocked(direct.native.verify).mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 35000));
    return false;
  });
  const normal = direct.transport.getMockImplementation()!;
  direct.transport.mockImplementation(async (input, init) =>
    String(input).endsWith("/heartbeat")
      ? Response.json({ error: { code: "VPN_UNAVAILABLE" } }, { status: 503 })
      : normal(input, init),
  );
  const manager = createVpnConnectionManager([direct.adapter, relay.adapter]);
  direct.lost.mockImplementation((code) => {
    void manager.connectionLost?.(code);
  });
  const connecting = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(120000);
  await connecting;
  expect(direct.lost).not.toHaveBeenCalled();
  expect(direct.row.status).toBe("CLOSED");
  expect(relay.native.start).toHaveBeenCalledOnce();
  expect(manager.current().phase).toBe("CONNECTED");
  await manager.disconnect("");
});

it("retains private configuration across heartbeat responses and tolerates one probe failure", async () => {
  const { adapter, native, transport, lost } = setup();
  const normal = transport.getMockImplementation()!;
  transport.mockImplementation(async (input, init) => {
    const response = await normal(input, init);
    if (!String(input).endsWith("/heartbeat")) return response;
    const value = await response.json();
    delete value.configuration;
    return Response.json(value);
  });
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.verify)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true)
    .mockResolvedValue(false);
  await vi.advanceTimersByTimeAsync(60000);
  expect(lost).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_EGRESS_MISMATCH");
  await adapter.disconnect();
});

it("ignores a late health check after disconnection", async () => {
  const { adapter, native, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  let finish!: (result: boolean) => void;
  vi.mocked(native.isUp).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(30000);
  await adapter.disconnect();
  finish(false);
  await vi.advanceTimersByTimeAsync(60000);
  expect(lost).not.toHaveBeenCalled();
});

it("confirms transient health timeouts before counting a failed monitoring cycle", async () => {
  const { adapter, native, lost, journal } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  // Reproduce near-budget probes without a real tunnel or browsing requests.
  vi.mocked(native.verify)
    .mockRejectedValueOnce(new Error("VPN_HTTPS_TIMEOUT"))
    .mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(true), 2200)),
    );
  await vi.advanceTimersByTimeAsync(34_000);
  expect(lost).not.toHaveBeenCalled();
  const checks = journal
    .current()
    .events.filter((event) => event.stage === "VERIFY");
  expect(checks.some((event) => event.code === "VPN_HTTPS_TIMEOUT")).toBe(true);
  expect(checks.at(-1)?.outcome).toBe("SUCCESS");
  vi.mocked(native.verify).mockRejectedValue(new Error("VPN_HTTPS_TIMEOUT"));
  await vi.advanceTimersByTimeAsync(31_000);
  expect(lost).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(31_000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_HTTPS_TIMEOUT");
  await adapter.disconnect();
});

it("does not launch the confirmation probe after disconnect during its pause", async () => {
  const { adapter, native, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.verify).mockRejectedValue(new Error("VPN_HTTPS_TIMEOUT"));
  await vi.advanceTimersByTimeAsync(27_750);
  const calls = vi.mocked(native.verify).mock.calls.length;
  await adapter.disconnect();
  await vi.advanceTimersByTimeAsync(35_000);
  expect(native.verify).toHaveBeenCalledTimes(calls);
  expect(lost).not.toHaveBeenCalled();
});

it.each(["VPN_DNS_FAILED", "VPN_HTTPS_FAILED", "ENGINE_UNAVAILABLE"])(
  "retains native string rejection %s after two failed health probes",
  async (code) => {
    const { adapter, native, lost } = setup();
    const connecting = adapter.connect(selection, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(2500);
    await connecting;
    vi.mocked(native.verify).mockRejectedValue(code);
    await vi.advanceTimersByTimeAsync(30000);
    expect(lost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    expect(lost).toHaveBeenCalledExactlyOnceWith(code);
    await adapter.disconnect();
  },
);

it("distinguishes a stopped native tunnel from an egress failure", async () => {
  const { adapter, native, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  vi.mocked(native.isUp).mockResolvedValue(false);
  await vi.advanceTimersByTimeAsync(30000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_TUNNEL_DOWN");
  await adapter.disconnect();
});

it("does not try other methods when the device's daily budget is exhausted", async () => {
  const direct = setup(),
    relay = setup(true);
  const normal = direct.transport.getMockImplementation()!;
  direct.transport.mockImplementation(async (input, init) =>
    init?.method === "POST" && String(input).endsWith("/sessions")
      ? Response.json(
          { error: { code: "DEMO_QUOTA_EXHAUSTED" } },
          { status: 403 },
        )
      : normal(input, init),
  );
  const manager = createVpnConnectionManager([direct.adapter, relay.adapter]);
  await manager.connect("", selection);
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    failure_code: "DEMO_QUOTA_EXHAUSTED",
  });
  expect(relay.native.prepare).not.toHaveBeenCalled();
});

it("reuses confirmed recovery but never skips cleanup after an uncertain stop", async () => {
  const recovery = { confirmed: false };
  const { adapter, native, requests, row } = setup(false, recovery);
  await adapter.recover!();
  expect(recovery.confirmed).toBe(true);
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(250);
  await connecting;
  expect(requests.filter((r) => r.url.endsWith("/current"))).toHaveLength(1);
  expect(native.stop).toHaveBeenCalledOnce();
  expect(recovery.confirmed).toBe(false);
  vi.mocked(native.stop).mockRejectedValueOnce(Error("VPN_TUNNEL_STOP_FAILED"));
  await expect(adapter.disconnect()).rejects.toThrow();
  expect(row.status).toBe("CLOSED");
  expect(recovery.confirmed).toBe(false);
  await adapter.disconnect();
  expect(recovery.confirmed).toBe(true);
});
it("accepts a verified three second HTTPS probe within the per-method budget", async () => {
  const { adapter, native } = setup();
  vi.mocked(native.verify).mockImplementation(
    () => new Promise((resolve) => setTimeout(() => resolve(true), 3000)),
  );
  const manager = createVpnConnectionManager([adapter]);
  const done = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(3250);
  await done;
  expect(manager.current().phase).toBe("CONNECTED");
  await manager.disconnect("");
});

it("survives an API heartbeat failure followed by a probe 5xx without combining failures", async () => {
  const { adapter, native, transport, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  const normal = transport.getMockImplementation()!;
  let failed = false;
  transport.mockImplementation(async (input, init) => {
    if (!failed && String(input).endsWith("/heartbeat")) {
      failed = true;
      return Response.json({}, { status: 503 });
    }
    return normal(input, init);
  });
  vi.mocked(native.verify)
    .mockRejectedValueOnce("VPN_SERVER_UNAVAILABLE")
    .mockRejectedValueOnce("VPN_SERVER_UNAVAILABLE");
  await vi.advanceTimersByTimeAsync(65_000);
  expect(lost).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(lost).not.toHaveBeenCalled();
  await adapter.disconnect();
});
it("bounds API outage grace and still detects a stopped tunnel immediately", async () => {
  const { adapter, native, transport, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  const normal = transport.getMockImplementation()!;
  transport.mockImplementation((input, init) =>
    String(input).endsWith("/heartbeat")
      ? Promise.resolve(Response.json({}, { status: 503 }))
      : normal(input, init),
  );
  await vi.advanceTimersByTimeAsync(90_000);
  expect(lost).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_SERVER_UNAVAILABLE");
  expect(native.isUp).toHaveBeenCalled();
  await adapter.disconnect();
});
it("stops a failed native tunnel even while the API is unavailable", async () => {
  const { adapter, native, transport, lost } = setup();
  const connecting = adapter.connect(selection, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2500);
  await connecting;
  const normal = transport.getMockImplementation()!;
  transport.mockImplementation((input, init) =>
    String(input).endsWith("/heartbeat")
      ? Promise.resolve(Response.json({}, { status: 503 }))
      : normal(input, init),
  );
  vi.mocked(native.isUp).mockResolvedValue(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(lost).toHaveBeenCalledExactlyOnceWith("VPN_TUNNEL_DOWN");
  await adapter.disconnect();
});
