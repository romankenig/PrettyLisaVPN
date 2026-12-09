import { afterEach, describe, expect, it, vi } from "vitest";
import { createVpnConnectionManager } from "../vpn/connection";
import { placeholderAdapters } from "../review/placeholders";
import type { ConnectionAdapter } from "../vpn/protocol";
import { attemptMessage } from "../vpn/attempt";

afterEach(() => vi.useRealTimers());
const selection = { mode: "COUNTRY", country_code: "DE" } as const;

describe("shipped placeholder connection executor", () => {
  it("tries every selected method once without a ten-second total cutoff", async () => {
    vi.useFakeTimers();
    const adapters = placeholderAdapters();
    adapters.forEach((a) => vi.spyOn(a, "connect"));
    const manager = createVpnConnectionManager(adapters);
    const phases: string[] = [];
    manager.subscribe(() => phases.push(manager.current().phase));
    const done = manager.connect("", selection);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(manager.current().phase).toBe("CONNECTING");
    expect(adapters[3].connect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(50_000);
    await done;
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: "METHODS_EXHAUSTED",
    });
    for (const adapter of adapters)
      expect(adapter.connect).toHaveBeenCalledOnce();
    expect(phases).not.toContain("CONNECTED");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a pending timer, does not advance, and restarts from WireGuard", async () => {
    vi.useFakeTimers();
    const adapters = placeholderAdapters();
    adapters.forEach((a) => vi.spyOn(a, "connect"));
    const manager = createVpnConnectionManager(adapters);
    const done = manager.connect("", selection);
    await vi.advanceTimersByTimeAsync(500);
    await manager.disconnect("");
    await done;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(adapters[1].connect).not.toHaveBeenCalled();
    expect(manager.current().phase).toBe("DISCONNECTED");
    const again = manager.connect("", selection);
    expect(adapters[0].connect).toHaveBeenCalledTimes(2);
    await manager.disconnect("");
    await again;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores double clicks and cancels on account change or disposal", async () => {
    vi.useFakeTimers();
    const manager = createVpnConnectionManager(placeholderAdapters());
    const first = manager.connect("", selection);
    await manager.connect("", selection);
    expect(vi.getTimerCount()).toBe(2);
    manager.setOwner?.("another-account");
    await first;
    await manager.disconnect("");
    expect(manager.current().phase).toBe("DISCONNECTED");
    const second = manager.connect("", selection);
    manager.dispose();
    await second;
    await manager.disconnect("");
    await manager.connect("", selection);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("continues after failure, stops on verified success and uses the adapter's details", async () => {
    const details = {
      protocol: "future",
      transport: "test",
      server: "test",
      encryption: "test",
      obfuscation: "none",
    };
    const calls: string[] = [];
    const adapter = (id: string, success: boolean): ConnectionAdapter => ({
      id,
      name: id,
      async connect() {
        calls.push(id);
        return success
          ? { connected: true, internetVerified: true, details }
          : { connected: false };
      },
      async disconnect() {
        calls.push(`stop-${id}`);
      },
    });
    const manager = createVpnConnectionManager([
      adapter("first", false),
      adapter("second", true),
      adapter("third", true),
    ]);
    await manager.connect("", selection);
    expect(calls).toEqual(["first", "stop-first", "second"]);
    expect(manager.current().phase).toBe("CONNECTED");
    expect(await manager.connectionDetails?.()).toBe(details);
    await manager.disconnect("");
    expect(calls.at(-1)).toBe("stop-second");
  });

  it("aborts fallback if cleanup fails instead of overlapping adapters", async () => {
    const next = vi.fn();
    const broken: ConnectionAdapter = {
      id: "broken",
      name: "broken",
      async connect() {
        throw Error("private detail");
      },
      async disconnect() {
        throw Error("private detail");
      },
    };
    const manager = createVpnConnectionManager([
      broken,
      { ...broken, id: "next", connect: next },
    ]);
    await manager.connect("", selection);
    expect(next).not.toHaveBeenCalled();
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: "CLEANUP_FAILED",
    });
    expect(JSON.stringify(manager.current())).not.toContain("private detail");
  });

  it("reports the exact current and previous public method names", () => {
    expect(
      attemptMessage({
        method: "WireGuard",
        previousMethod: null,
        retry: false,
      }),
    ).toBe("Пробую WireGuard…");
    expect(
      attemptMessage({
        method: "AmneziaWG",
        previousMethod: "WireGuard",
        retry: true,
      }),
    ).toBe("WireGuard не подключился, пробую AmneziaWG…");
  });
});

it("waits for VPN handoff before reserving access and cancellation prevents a late connect", async () => {
  const adapter = placeholderAdapters()[0];
  const start = vi.spyOn(adapter, "connect");
  let finish!: () => void;
  const handoff = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const manager = createVpnConnectionManager(
    [adapter],
    undefined,
    undefined,
    handoff,
  );
  const connecting = manager.connect("", selection);
  expect(handoff).toHaveBeenCalledOnce();
  expect(start).not.toHaveBeenCalled();
  const stopping = manager.disconnect("");
  finish();
  await Promise.all([connecting, stopping]);
  expect(start).not.toHaveBeenCalled();
  expect(manager.current().phase).toBe("DISCONNECTED");
});
it("cancellation retries retained cleanup after the attempt promise rejects", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let stops = 0;
  const adapter = {
    id: "wireguard",
    name: "WireGuard",
    async connect() {
      await gate;
      return { connected: false as const };
    },
    async disconnect() {
      if (++stops === 1) throw new Error("transient stop failure");
    },
  };
  const manager = createVpnConnectionManager([adapter]);
  const connecting = manager.connect("", { mode: "AUTO" });
  const stopping = manager.disconnect("");
  release();
  await Promise.all([connecting, stopping]);
  expect(stops).toBe(2);
  expect(manager.current().phase).toBe("DISCONNECTED");
});

it.each([false, true])(
  "fences late success and only advances after confirmed cleanup (%s)",
  async (cleanupFails) => {
    vi.useFakeTimers();
    let release!: (
      value: Awaited<ReturnType<ConnectionAdapter["connect"]>>,
    ) => void;
    let cleanup!: () => void;
    let signal!: AbortSignal;
    const adapter: ConnectionAdapter = {
      id: "wireguard",
      name: "WireGuard",
      connect: vi.fn((_selection, budget) => {
        signal = budget;
        return new Promise<Awaited<ReturnType<ConnectionAdapter["connect"]>>>(
          (resolve) => {
            release = resolve;
          },
        );
      }),
      disconnect: vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            cleanup = () => (cleanupFails ? reject(Error("stop")) : resolve());
          }),
      ),
    };
    const next = {
      ...adapter,
      id: "next",
      connect: vi.fn().mockResolvedValue({ connected: false }),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const manager = createVpnConnectionManager([adapter, next]);
    const states: string[] = [];
    manager.subscribe(() => states.push(manager.current().phase));
    const done = manager.connect("", selection);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(signal.aborted).toBe(true);
    expect(manager.current()).toMatchObject({
      phase: "CONNECTING",
      attempt: { cleaning: true },
    });
    expect(next.connect).not.toHaveBeenCalled();
    release({
      connected: true,
      internetVerified: true,
      details: {
        protocol: "WireGuard",
        transport: "UDP",
        server: "test",
        encryption: "test",
        obfuscation: "none",
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    await manager.connect("", selection);
    expect(adapter.connect).toHaveBeenCalledOnce();
    expect(next.connect).not.toHaveBeenCalled();
    cleanup();
    await done;
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: cleanupFails ? "CLEANUP_FAILED" : "METHODS_EXHAUSTED",
    });
    expect(next.connect).toHaveBeenCalledTimes(cleanupFails ? 0 : 1);
    expect(states).not.toContain("CONNECTED");
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("gives the next method a fresh budget and accepts success after ten seconds", async () => {
  vi.useFakeTimers();
  const details = {
    protocol: "test",
    transport: "test",
    server: "test",
    encryption: "test",
    obfuscation: "test",
  };
  const first: ConnectionAdapter = {
    id: "wireguard",
    name: "WireGuard",
    connect: (_s, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
  const second: ConnectionAdapter = {
    ...first,
    id: "wireguard_relay",
    connect: () =>
      new Promise((resolve) =>
        setTimeout(
          () => resolve({ connected: true, internetVerified: true, details }),
          12_000,
        ),
      ),
  };
  const manager = createVpnConnectionManager([first, second]);
  const done = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(manager.current()).toMatchObject({
    phase: "CONNECTING",
    attempt: { index: 2, total: 2 },
  });
  expect(first.disconnect).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(12_000);
  await done;
  expect(manager.current().phase).toBe("CONNECTED");
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["AUTH_INVALID", "DEVICE_REVOKED", "FREE_QUOTA_EXHAUSTED"])(
  "does not retry terminal access failure %s",
  async (code) => {
    const first: ConnectionAdapter = {
      id: "wireguard",
      name: "WireGuard",
      connect: async () => {
        throw Error(code);
      },
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const next = { ...first, id: "next", connect: vi.fn() };
    const manager = createVpnConnectionManager([first, next]);
    await manager.connect("", selection);
    expect(first.disconnect).toHaveBeenCalledOnce();
    expect(next.connect).not.toHaveBeenCalled();
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: code,
    });
  },
);
