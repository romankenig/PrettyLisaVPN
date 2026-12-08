import { afterEach, describe, expect, it, vi } from "vitest";
import { createVpnConnectionManager } from "../vpn/connection";
import { placeholderAdapters } from "../review/placeholders";
import type { ConnectionAdapter } from "../vpn/protocol";
import { attemptMessage } from "../vpn/attempt";

afterEach(() => vi.useRealTimers());
const selection = { mode: "COUNTRY", country_code: "DE" } as const;

describe("shipped placeholder connection executor", () => {
  it("caps the entire sequential fallback at ten seconds", async () => {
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
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: "VPN_SETUP_TIMEOUT",
      cleanupPending: false,
    });
    expect(adapters[4].connect).not.toHaveBeenCalled();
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

it("includes handoff in the deadline and fences late completion", async () => {
  vi.useFakeTimers();
  let release!: () => void;
  const adapter = placeholderAdapters()[0];
  const start = vi.spyOn(adapter, "connect");
  const manager = createVpnConnectionManager(
    [adapter],
    undefined,
    undefined,
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const done = manager.connect("", selection);
  await vi.advanceTimersByTimeAsync(10_000);
  await done;
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    failure_code: "VPN_SETUP_TIMEOUT",
    cleanupPending: true,
  });
  await manager.connect("", selection);
  expect(start).not.toHaveBeenCalled();
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(start).not.toHaveBeenCalled();
  expect(manager.current()).toMatchObject({
    phase: "FAILED",
    cleanupPending: false,
  });
  expect(vi.getTimerCount()).toBe(0);
});
it.each([false, true])(
  "fences late native success and preserves failed cleanup (%s)",
  async (cleanupFails) => {
    vi.useFakeTimers();
    let release!: (
      result: Awaited<ReturnType<ConnectionAdapter["connect"]>>,
    ) => void;
    let cleanup!: () => void;
    const adapter: ConnectionAdapter = {
      id: "wireguard",
      name: "WireGuard",
      connect: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<ConnectionAdapter["connect"]>>>(
            (resolve) => {
              release = resolve;
            },
          ),
      ),
      disconnect: vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            cleanup = () => (cleanupFails ? reject(Error("stop")) : resolve());
          }),
      ),
    };
    const next = { ...adapter, id: "next", connect: vi.fn() };
    const manager = createVpnConnectionManager([adapter, next]);
    const states: string[] = [];
    manager.subscribe(() => states.push(manager.current().phase));
    const done = manager.connect("", selection);
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    expect(manager.current()).toMatchObject({
      failure_code: "VPN_SETUP_TIMEOUT",
      cleanupPending: true,
    });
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
    expect(adapter.disconnect).toHaveBeenCalledOnce();
    cleanup();
    await vi.advanceTimersByTimeAsync(0);
    expect(manager.current()).toMatchObject({
      phase: "FAILED",
      failure_code: cleanupFails ? "CLEANUP_FAILED" : "VPN_SETUP_TIMEOUT",
    });
    expect(next.connect).not.toHaveBeenCalled();
    expect(states).not.toContain("CONNECTED");
    expect(vi.getTimerCount()).toBe(0);
  },
);
