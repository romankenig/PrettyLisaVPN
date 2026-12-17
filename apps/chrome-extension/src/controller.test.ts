import { describe, expect, it, vi } from "vitest";
import { Controller, type Ports, type PrivateState } from "./controller";
import { emptyTraffic } from "../../../packages/client-routing/traffic";
import { methods } from "./methods";
import {
  controlsProxy,
  proxyAuth,
  proxySettings,
  validateLease,
  type Lease,
} from "./model";

const id = "11111111-1111-4111-8111-111111111111";
const ready = (): Lease => ({
  id,
  method: "https_proxy",
  status: "READY",
  code: null,
  country: "NL",
  expires_at: new Date(Date.now() + 600000).toISOString(),
  configuration: {
    proxy: {
      scheme: "https",
      host: "proxy-nl.prettylisavpn.com",
      port: 40001,
      username: id,
      password: "22222222-2222-4222-8222-222222222222",
    },
    expected_egress_ips: ["81.31.245.143"],
    scope: "browser",
    dns: "remote",
    ipv6: "blocked",
  },
});
function fixture() {
  let saved: PrivateState | undefined;
  let closed = false;
  const calls: { path: string; origin: string; options: RequestInit }[] = [];
  const io: Ports = {
    load: async () => saved,
    save: async (value) => {
      saved = structuredClone(value);
    },
    installation: async () => id,
    apply: vi.fn(async () => {}),
    clear: vi.fn(async () => {}),
    verify: vi.fn(async () => {}),
    sleep: async () => {},
    fetch: vi.fn(async (input, options = {}) => {
      const path = new URL(String(input)).pathname;
      calls.push({ path, origin: new URL(String(input)).origin, options });
      if (path.endsWith("/probe"))
        return Response.json({ verified: true, ip: "81.31.245.143" });
      if (path.endsWith("/current")) return Response.json(null);
      if (options.method === "DELETE") closed = true;
      return Response.json({ ...ready(), status: closed ? "CLOSED" : "READY" });
    }),
  };
  const controller = new Controller(io);
  controller.state.session = {
    session_id: id,
    access_token: "test-access",
    refresh_token: "test-refresh",
  };
  return { controller, io, calls, saved: () => saved };
}
describe("browser lease lifecycle", () => {
  it("binds remote changes to the signed-in session and selected target", async () => {
    const { controller, calls } = fixture();
    controller.state.account = {
      id,
      email: "user@example.org",
      plan: "FREE",
      active_device_count: 2,
    };
    const target = "22222222-2222-4222-8222-222222222222";
    await expect(controller.devicePreferences(target, id)).rejects.toThrow(
      "SIGN_IN_REQUIRED",
    );
    await expect(controller.devicePreferences(id, "../")).rejects.toThrow(
      "INVALID_REQUEST",
    );
    expect(calls).toHaveLength(0);
    await controller.devicePreferences(id, target);
    const change = {
      revision: 3,
      rules: {
        mode: "exclude",
        include: [],
        exclude: [],
        automatic: false,
        methods: ["wireguard"],
      },
    };
    await controller.devicePreferences(id, target, change);
    expect(calls.map((c) => c.path)).toEqual(
      Array(2).fill("/devices/" + target + "/preferences"),
    );
    expect(calls[1].options.method).toBe("POST");
    expect(JSON.parse(String(calls[1].options.body))).toEqual(change);
  });
  it("accepts a pending remote policy without ever changing an active proxy", async () => {
    const { controller, io } = fixture();
    controller.state.account = {
      id,
      email: "user@example.org",
      plan: "FREE",
      active_device_count: 1,
    };
    controller.state.traffic = emptyTraffic();
    controller.state.lease = ready();
    io.fetch = vi.fn(async (url, options = {}) => {
      if (String(url).endsWith("/services"))
        return Response.json({ services: [] });
      expect(new Headers(options.headers).get("Content-Type")).toBe(
        "application/json",
      );
      return Response.json({
        pending: true,
        rules: {
          methods: ["https_proxy"],
          mode: "all",
          include: [],
          exclude: [],
          automatic: false,
        },
      });
    });
    await controller.syncPreferences();
    expect(controller.state.traffic.automatic_route).not.toBe(false);
    delete controller.state.lease;
    await controller.syncPreferences();
    expect(controller.state.traffic.automatic_route).toBe(false);
    expect(io.clear).not.toHaveBeenCalled();
  });
  it("blocks OTP before component installation and discovers installation without resetting a session or settings", async () => {
    const { controller, io } = fixture();
    io.componentRequired = true;
    controller.state.session = undefined;
    controller.state.selectedMethods = ["vless", "wireguard"];
    controller.state.error = "NATIVE_IDENTITY_UNAVAILABLE";
    await expect(controller.requestOtp("fixture@example.com")).rejects.toThrow(
      "COMPONENT_REQUIRED",
    );
    await expect(controller.demo()).rejects.toThrow("COMPONENT_REQUIRED");
    expect(io.fetch).not.toHaveBeenCalled();
    io.native = {
      available: vi.fn(async () => true),
      identity: vi.fn(async () => id),
      keys: vi.fn(),
      start: vi.fn(),
      renew: vi.fn(),
      stop: vi.fn(),
      close: vi.fn(),
    };
    io.installation = vi.fn(async () => id);
    await controller.checkComponent();
    expect(controller.snapshot().nativeAvailable).toBe(true);
    expect(controller.state.error).toBeNull();
    expect(controller.state.selectedMethods).toEqual(["vless", "wireguard"]);
    expect(io.installation).toHaveBeenCalledOnce();
    expect(io.native.start).not.toHaveBeenCalled();
    io.fetch = vi.fn(async () => Response.json({ status: "accepted" }));
    await controller.requestOtp("fixture@example.com");
    expect(controller.state.otpEmail).toBe("fixture@example.com");
  });
  it("does not replace a live native proxy during component discovery", async () => {
    const { controller, io } = fixture();
    controller.state.wanted = true;
    io.installation = vi.fn();
    await controller.checkComponent();
    expect(io.installation).not.toHaveBeenCalled();
    expect(io.clear).not.toHaveBeenCalled();
  });
  it("does not register an account or DEMO device before durable identity is available", async () => {
    const { controller, io } = fixture();
    controller.state.session = undefined;
    io.installation = async () => {
      throw Error("NATIVE_IDENTITY_UNAVAILABLE");
    };
    await expect(
      controller.login("fixture@example.com", "123456"),
    ).rejects.toThrow("NATIVE_IDENTITY_UNAVAILABLE");
    await expect(controller.demo()).rejects.toThrow(
      "NATIVE_IDENTITY_UNAVAILABLE",
    );
    expect(io.fetch).not.toHaveBeenCalled();
    expect(controller.state.session).toBeUndefined();
  });
  it("does not restart an exhausted connection through alarms, proxy errors or worker restart", async () => {
    const { controller, io } = fixture();
    const fetch = io.fetch;
    io.fetch = vi.fn(async (input, options) => {
      if (String(input).includes("/probe")) throw Error("offline");
      return fetch(input, options);
    });
    await controller.connect("NL").catch((error) => controller.fail(error));
    expect(controller.snapshot().phase).toBe("FAILED");
    vi.mocked(io.fetch).mockClear();
    await controller.tick();
    await controller.checkProxy();
    const restored = new Controller(io);
    await restored.init();
    await restored.tick();
    await restored.checkProxy();
    expect(restored.snapshot()).toMatchObject({
      phase: "FAILED",
      error: "NETWORK_ERROR",
    });
    expect(io.fetch).not.toHaveBeenCalled();
    expect(io.clear).not.toHaveBeenCalled();
  });
  it("allows an explicit new connection after a terminal failed attempt", async () => {
    const { controller, io } = fixture();
    const fetch = io.fetch;
    io.fetch = async (input, options) => {
      if (String(input).includes("/probe")) throw Error("offline");
      return fetch(input, options);
    };
    await controller.connect("NL").catch((error) => controller.fail(error));
    await controller.disconnect();
    io.fetch = async (input) =>
      String(input).includes("/probe")
        ? Response.json({ verified: true, ip: "81.31.245.143" })
        : Response.json(ready());
    await controller.connect("NL");
    expect(controller.snapshot().phase).toBe("CONNECTED");
    expect(controller.state.connectionAttemptFailed).toBeUndefined();
  });
  it.each([
    "VPN_NO_AVAILABLE_NODE",
    "VPN_METHOD_UNAVAILABLE",
    "VPN_NO_AVAILABLE_RELAY",
    "NETWORK_ERROR",
  ])(
    "settles a cancelled allocation only when recovery confirms rejection: %s",
    async (code) => {
      const { controller, io } = fixture();
      controller.state.pending = {
        id,
        key: "test-public-key",
        country: "AUTO",
        method: "https_proxy",
      };
      io.fetch = async (input) =>
        String(input).endsWith("/current")
          ? Response.json(null)
          : Response.json({ error: { code } }, { status: 503 });
      await controller.disconnect();
      expect(Boolean(controller.state.pending)).toBe(code === "NETWORK_ERROR");
      expect(controller.state.error).toBe(
        code === "NETWORK_ERROR" ? "VPN_CLEANUP_PENDING" : null,
      );
    },
  );
  it("preserves an admission error on a later timer tick instead of looking for a nonexistent lease", async () => {
    const { controller, io } = fixture();
    controller.state.wanted = true;
    controller.state.phase = "FAILED";
    controller.state.error = "VPN_NO_AVAILABLE_NODE";
    await controller.tick();
    expect(controller.snapshot().error).toBe("VPN_NO_AVAILABLE_NODE");
    expect(io.fetch).not.toHaveBeenCalled();
  });
  it("does not extend the proof deadline while waiting for token refresh", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = fixture();
      const original = io.fetch;
      io.fetch = async (input, options) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/probe")) return Response.json({}, { status: 401 });
        if (path === "/auth/refresh")
          return new Promise<Response>((_resolve, reject) => {
            options!.signal!.addEventListener("abort", () =>
              reject(Error("aborted")),
            );
          });
        return original(input, options);
      };
      controller.state.lease = ready();
      controller.state.wanted = true;
      await vi.advanceTimersByTimeAsync(0);
      const check = controller.checkProxy();
      await vi.advanceTimersByTimeAsync(8000);
      await check;
      expect(controller.snapshot().phase).toBe("FAILED");
      expect(controller.snapshot().error).toBe("NETWORK_ERROR");
      controller.cancel();
      await vi.advanceTimersByTimeAsync(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("saves method checkboxes locally without waiting for account or native discovery", async () => {
    const { controller, io } = fixture();
    io.fetch = vi.fn(async () => {
      throw Error("offline");
    });
    await controller.selectMethods(["wireguard", "https_proxy"]);
    expect(controller.snapshot().selectedMethods).toEqual([
      "wireguard",
      "https_proxy",
    ]);
    expect(io.fetch).not.toHaveBeenCalled();
  });
  it("pins a usable checked method when disabling automatic selection without a native host", async () => {
    const { controller } = fixture();
    controller.state.selectedMethods = ["wireguard", "https_proxy"];
    controller.state.method = "wireguard";
    controller.state.nativeAvailable = false;
    await controller.setAutomaticMethod(false);
    expect(controller.snapshot().selectedMethods).toEqual(["https_proxy"]);
    await controller.setAutomaticMethod(true);
    expect(controller.snapshot().selectedMethods).toEqual([
      "wireguard",
      "https_proxy",
    ]);
  });
  it("bounds stalled server preparation to ten seconds without losing its lease", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = fixture();
      const original = io.fetch;
      io.fetch = async (input, options) => {
        const path = new URL(String(input)).pathname;
        if (options?.method === "POST" && path === "/vpn/sessions")
          return Response.json({
            ...ready(),
            status: "PROVISIONING",
            configuration: null,
          });
        if (path === "/vpn/sessions/" + id)
          return new Promise<Response>((_resolve, reject) => {
            options!.signal!.addEventListener("abort", () =>
              reject(Error("aborted")),
            );
          });
        return original(input, options);
      };
      const connecting = controller.connect("AUTO");
      const rejected = expect(connecting).rejects.toThrow("CONNECTION_TIMEOUT");
      await vi.advanceTimersByTimeAsync(10000);
      await rejected;
      expect(controller.state.lease?.id).toBe(id);
      expect(controller.snapshot().phase).not.toBe("CONNECTED");
    } finally {
      vi.useRealTimers();
    }
  });
  it("gives the proof its own budget after slow server preparation", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = fixture();
      const original = io.fetch;
      io.fetch = async (input, options) => {
        const path = new URL(String(input)).pathname;
        if (options?.method === "POST" && path === "/vpn/sessions")
          await new Promise((resolve) => setTimeout(resolve, 9000));
        if (path.endsWith("/probe"))
          await new Promise((resolve) => setTimeout(resolve, 6000));
        return original(input, options);
      };
      const connecting = controller.connect("AUTO");
      const outcome = expect(connecting).resolves.toBeUndefined();
      await vi.advanceTimersByTimeAsync(8000);
      expect(controller.snapshot().preparingMethod).toBe(true);
      await vi.advanceTimersByTimeAsync(1000);
      expect(controller.snapshot().preparingMethod).toBeUndefined();
      expect(controller.snapshot().phase).toBe("VERIFYING");
      await vi.advanceTimersByTimeAsync(6000);
      await outcome;
      expect(controller.snapshot().phase).toBe("CONNECTED");
    } finally {
      vi.useRealTimers();
    }
  });
  it("interrupts only account refresh while keeping the current connection", async () => {
    const { controller, io } = fixture();
    controller.state.wanted = true;
    controller.state.phase = "CONNECTED";
    io.fetch = vi.fn(
      (_input, options) =>
        new Promise<Response>((_resolve, reject) => {
          options!.signal!.addEventListener("abort", () =>
            reject(Error("aborted")),
          );
        }),
    );
    const refreshing = controller.refreshAccount();
    const rejected = expect(refreshing).rejects.toThrow("REFRESH_INTERRUPTED");
    await vi.waitFor(() => expect(io.fetch).toHaveBeenCalledOnce());
    controller.interruptAccountRefresh();
    await rejected;
    expect(controller.state.wanted).toBe(true);
    expect(controller.state.phase).toBe("CONNECTED");
    expect(io.clear).not.toHaveBeenCalled();
    expect(io.fetch).toHaveBeenCalledOnce();
  });
  it("retries a cold proxy proof without allocating another session", async () => {
    const { controller, io, calls } = fixture();
    const fetch = io.fetch;
    let probes = 0;
    io.fetch = async (input, options) => {
      if (new URL(String(input)).pathname.endsWith("/probe") && ++probes === 1)
        throw TypeError("cold proxy");
      return fetch(input, options);
    };
    await controller.connect("AUTO");
    expect(probes).toBe(2);
    expect(controller.snapshot().phase).toBe("CONNECTED");
    expect(calls.filter((call) => call.options.method === "POST")).toHaveLength(
      1,
    );
    expect(calls.some((call) => call.options.method === "DELETE")).toBe(false);
  });
  it("does not continue account refresh after its version request is cancelled", async () => {
    const { controller, io } = fixture();
    io.fetch = vi.fn(
      (_input, options) =>
        new Promise<Response>((_resolve, reject) => {
          options!.signal!.addEventListener("abort", () =>
            reject(Error("aborted")),
          );
        }),
    );
    const refreshing = controller.refreshAccount();
    const rejected = expect(refreshing).rejects.toThrow("OPERATION_CANCELLED");
    await vi.waitFor(() => expect(io.fetch).toHaveBeenCalledOnce());
    await controller.disconnectLocally();
    await rejected;
    expect(io.fetch).toHaveBeenCalledOnce();
  });
  it("disconnects locally and signs out without waiting for offline cleanup, then retries it", async () => {
    const { controller, io, saved } = fixture();
    controller.state.lease = ready();
    controller.state.wanted = true;
    controller.state.phase = "CONNECTED";
    const original = io.fetch;
    io.fetch = vi.fn(async () => {
      throw TypeError("offline");
    });
    await controller.logout();
    expect(io.fetch).not.toHaveBeenCalled();
    expect(io.clear).toHaveBeenCalled();
    expect(controller.snapshot()).toMatchObject({
      signedIn: false,
      phase: "DISCONNECTED",
      error: null,
    });
    expect(saved()?.session).toBeUndefined();
    expect(saved()?.cleanupSessions).toHaveLength(1);
    await controller.drainCleanup();
    expect(controller.state.cleanupSessions).toHaveLength(1);
    expect(controller.snapshot().error).toBeNull();
    io.fetch = original;
    await controller.drainCleanup();
    expect(controller.state.cleanupSessions).toEqual([]);
    expect(controller.state.session).toBeUndefined();
  });
  it("aborts a slow API call when disconnecting locally", async () => {
    const { controller, io } = fixture();
    io.fetch = vi.fn(
      (_input, options) =>
        new Promise<Response>((_resolve, reject) => {
          options!.signal!.addEventListener("abort", () =>
            reject(Error("aborted")),
          );
        }),
    );
    const connecting = controller.connect("AUTO");
    const rejected = expect(connecting).rejects.toThrow("OPERATION_CANCELLED");
    await vi.waitFor(() => expect(io.fetch).toHaveBeenCalled());
    await controller.disconnectLocally();
    await rejected;
    expect(controller.snapshot()).toMatchObject({
      phase: "DISCONNECTED",
      error: null,
    });
    expect(io.apply).not.toHaveBeenCalled();
  });
  it("pins one checkbox when automatic selection is disabled", async () => {
    const { controller, io } = fixture();
    controller.state.selectedMethods = ["https_proxy", "wireguard"];
    controller.state.method = "https_proxy";
    await controller.setAutomaticMethod(false);
    expect(controller.state.selectedMethods).toEqual(["https_proxy"]);
    io.fetch = vi.fn(async () => Response.json({ countries: [] }));
    delete controller.state.session;
    await controller.selectMethods(["https_proxy", "wireguard"]);
    expect(controller.state.selectedMethods).toEqual(["wireguard"]);
    await controller.setAutomaticMethod(true);
    expect(controller.snapshot().automaticMethod).toBe(true);
    expect(controller.state.selectedMethods).toEqual([
      "https_proxy",
      "wireguard",
    ]);
  });
  it("does not repeat a failed manually selected method on three AUTO nodes", async () => {
    const { controller, io, calls } = fixture();
    controller.state.selectedMethods = ["https_proxy"];
    controller.state.automaticMethod = false;
    const fetch = io.fetch;
    io.fetch = async (input, options) => {
      if (new URL(String(input)).pathname.endsWith("/probe"))
        throw TypeError("network unavailable");
      return fetch(input, options);
    };
    await expect(controller.connect("AUTO")).rejects.toThrow("NETWORK_ERROR");
    expect(
      calls.filter(
        (call) =>
          call.path === "/vpn/sessions" && call.options.method === "POST",
      ),
    ).toHaveLength(1);
    expect(io.clear).not.toHaveBeenCalled();
  });
  it.each([2, 3, 4])(
    "retries AUTO at most three times without a DIRECT gap (success %s)",
    async (successAt) => {
      const { controller, io } = fixture();
      let allocations = 0;
      let closed = false;
      const keys: string[] = [];
      io.fetch = vi.fn(async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/current")) return Response.json(null);
        if (path.endsWith("/probe")) {
          if (allocations < successAt) throw TypeError("network unavailable");
          return Response.json({ verified: true, ip: "81.31.245.143" });
        }
        if (path === "/vpn/sessions" && options.method === "POST") {
          if (allocations) expect(closed).toBe(true);
          allocations++;
          closed = false;
          keys.push(new Headers(options.headers).get("Idempotency-Key")!);
        }
        if (options.method === "DELETE") closed = true;
        return Response.json({
          ...ready(),
          status: closed ? "CLOSED" : "READY",
        });
      });
      if (successAt <= 3) {
        await controller.connect("AUTO");
        expect(controller.snapshot().phase).toBe("CONNECTED");
      } else
        await expect(controller.connect("AUTO")).rejects.toThrow(
          "NETWORK_ERROR",
        );
      expect(allocations).toBe(Math.min(successAt, 3));
      expect(new Set(keys).size).toBe(allocations);
      expect(io.clear).not.toHaveBeenCalled();
      await controller.disconnect();
      expect(io.clear).toHaveBeenCalledOnce();
    },
  );
  it.each(["pending", "cancelled"])(
    "does not retry AUTO after %s cleanup",
    async (mode) => {
      const { controller, io } = fixture();
      let allocations = 0;
      let closed = false;
      io.fetch = vi.fn(async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/current")) return Response.json(null);
        if (path.endsWith("/probe")) throw TypeError("network unavailable");
        if (path === "/vpn/sessions" && options.method === "POST")
          allocations++;
        if (options.method === "DELETE" && mode === "cancelled") {
          controller.cancel();
          closed = true;
        }
        return Response.json({
          ...ready(),
          status: closed ? "CLOSED" : "READY",
        });
      });
      if (mode === "pending")
        await expect(controller.connect("AUTO")).rejects.toThrow(
          "VPN_CLEANUP_PENDING",
        );
      else await controller.connect("AUTO");
      expect(allocations).toBe(1);
      expect(controller.snapshot().phase).not.toBe("CONNECTED");
      expect(io.clear).not.toHaveBeenCalled();
    },
  );
  it("persists revoked auth even if the support journal cannot be cleared", async () => {
    const { controller, io, saved } = fixture();
    io.supportStore = {
      load: async () => undefined,
      save: async () => {
        throw Error("SUPPORT_STORAGE_UNAVAILABLE");
      },
    };
    io.fetch = async () => new Response("", { status: 401 });
    await expect(controller.devices()).rejects.toThrow(
      "SUPPORT_STORAGE_UNAVAILABLE",
    );
    expect(saved()?.session).toBeUndefined();
    expect(saved()?.account).toBeNull();
    expect(controller.snapshot().signedIn).toBe(false);
  });
  it("persists the OTP cooldown through popup/worker restart and changing email", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = fixture();
      delete controller.state.session;
      io.fetch = vi.fn(async () =>
        Response.json({ status: "accepted" }, { status: 202 }),
      );
      await controller.requestOtp("preview@example.com");
      const deadline = Date.now() + 60000;
      expect(controller.snapshot().otpResendAt).toBe(deadline);
      const restarted = new Controller(io);
      await restarted.init();
      await restarted.resetOtp();
      await expect(restarted.requestOtp("other@example.com")).rejects.toThrow(
        "OTP_COOLDOWN",
      );
      vi.advanceTimersByTime(59999);
      await expect(restarted.requestOtp("other@example.com")).rejects.toThrow(
        "OTP_COOLDOWN",
      );
      vi.advanceTimersByTime(1);
      await restarted.requestOtp("other@example.com");
      expect(io.fetch).toHaveBeenCalledTimes(2);
      expect(restarted.snapshot().otpResendAt).toBe(deadline + 60000);
    } finally {
      vi.useRealTimers();
    }
  });
  it("publishes CONNECTING before network work and honors cancellation during lease lookup", async () => {
    const { controller, io } = fixture();
    let resolve!: (value: Response) => void;
    io.fetch = vi.fn(
      () =>
        new Promise<Response>((r) => {
          resolve = r;
        }),
    );
    const connecting = controller.connect("AUTO");
    expect(controller.snapshot().phase).toBe("CONNECTING");
    await vi.waitFor(() => expect(io.fetch).toHaveBeenCalledOnce());
    controller.cancel();
    resolve(Response.json(null));
    await expect(connecting).rejects.toThrow("OPERATION_CANCELLED");
    await controller.disconnect();
    expect(controller.state.wanted).toBe(false);
    expect(controller.snapshot().phase).toBe("DISCONNECTED");
    expect(io.fetch).toHaveBeenCalledOnce();
    expect(io.apply).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "honors automatic routing (%s) only after strict proof in exclude mode",
    async (automatic_route) => {
      const { controller, io } = fixture();
      controller.state.traffic = {
        ...emptyTraffic(),
        mode: "exclude",
        automatic_route,
      };
      controller.state.traffic.exclude.masks = ["example.com"];
      await controller.connect("AUTO");
      expect(io.apply).toHaveBeenCalledWith(expect.anything(), {
        mode: "exclude",
        domains: ["example.com"],
        automatic_route: false,
      });
      expect(io.apply).toHaveBeenLastCalledWith(expect.anything(), {
        mode: "exclude",
        domains: ["example.com"],
        automatic_route,
      });
      const previous = vi.mocked(io.apply).mock.calls.length;
      await controller.checkProxy();
      expect(io.apply).toHaveBeenCalledTimes(previous);
    },
  );
  it("does not repeat current/ready requests on a fresh successful connect", async () => {
    const { controller, calls } = fixture();
    await controller.connect("AUTO");
    expect(calls.filter((call) => call.path.endsWith("/current"))).toHaveLength(
      1,
    );
    expect(calls.some((call) => call.path === "/vpn/sessions/" + id)).toBe(
      false,
    );
    expect(controller.snapshot().phase).toBe("CONNECTED");
  });
  it.each([false, true])(
    "warms idle lease recovery without trusting a stale response (stale: %s)",
    async (stale) => {
      const { controller, io, calls } = fixture();
      const original = io.fetch;
      let resolveCurrent!: (value: Response) => void;
      let currentReads = 0;
      io.fetch = async (input, options) => {
        const path = new URL(String(input)).pathname;
        if (path === "/version")
          return Response.json({ application_version: "1.4.1" });
        if (path === "/me")
          return Response.json({
            id,
            email: "test@example.com",
            plan: "PREMIUM",
          });
        if (path === "/vpn/countries") return Response.json({ countries: [] });
        if (path.endsWith("/current") && ++currentReads === 1)
          return new Promise<Response>((resolve) => {
            resolveCurrent = resolve;
          });
        return original(input, options);
      };
      await controller.refreshAccount();
      expect(resolveCurrent).toBeTypeOf("function");
      if (stale) controller.cancel();
      resolveCurrent(Response.json(null));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await controller.connect("AUTO");
      expect(currentReads).toBe(stale ? 2 : 1);
      expect(
        calls.filter((call) => call.path === "/vpn/sessions"),
      ).toHaveLength(1);
    },
  );
  it.each([
    [502, "<html>Bad gateway</html>", "SERVICE_UNAVAILABLE"],
    [503, "", "SERVICE_UNAVAILABLE"],
    [429, "", "RATE_LIMITED"],
    [200, "<html>Unexpected page</html>", "INVALID_RESPONSE"],
    [200, "{}", "INVALID_RESPONSE"],
    [
      503,
      '{"error":{"code":"email_service_unavailable"}}',
      "EMAIL_SERVICE_UNAVAILABLE",
    ],
  ])(
    "handles OTP response %s without advancing or replaying the request",
    async (status, body, code) => {
      const { controller, io } = fixture();
      delete controller.state.session;
      io.fetch = vi.fn(async () => new Response(body, { status }));
      await expect(
        controller.requestOtp("preview@example.com"),
      ).rejects.toThrow(code);
      expect(controller.snapshot().otpEmail).toBeNull();
      expect(io.fetch).toHaveBeenCalledOnce();
      io.fetch = vi.fn(async () =>
        Response.json({ status: "accepted" }, { status: 202 }),
      );
      controller.state.error = "NETWORK_ERROR";
      await controller.requestOtp("preview@example.com");
      expect(controller.snapshot()).toMatchObject({
        otpEmail: "preview@example.com",
        error: null,
      });
    },
  );
  it("classifies a broken response stream as a network failure", async () => {
    const { controller, io } = fixture();
    io.fetch = async () =>
      new Response(
        new ReadableStream({
          start(stream) {
            stream.error(new Error("connection lost"));
          },
        }),
      );
    await expect(controller.requestOtp("preview@example.com")).rejects.toThrow(
      "NETWORK_ERROR",
    );
  });
  it("clears revoked auth even when the gateway returns a non-JSON 401", async () => {
    const { controller, io } = fixture();
    io.fetch = async () => new Response("", { status: 401 });
    await expect(controller.devices()).rejects.toThrow("SIGN_IN_REQUIRED");
    expect(controller.snapshot().signedIn).toBe(false);
    expect(io.clear).toHaveBeenCalled();
  });
  it("saves route preferences only after cleanup and keeps DEMO's primary full mode", async () => {
    const { controller, io } = fixture();
    await controller.connect("NL");
    const traffic = {
      ...emptyTraffic(),
      mode: "exclude" as const,
      automatic_route: false,
    };
    traffic.exclude.masks = ["example.com"];
    await controller.saveTraffic(traffic);
    expect(controller.snapshot().phase).toBe("DISCONNECTED");
    expect(controller.snapshot().traffic).toEqual(traffic);
    expect(io.clear).toHaveBeenCalled();
    controller.state.account = {
      id,
      email: null,
      plan: "DEMO",
      active_device_count: 1,
    };
    expect(controller.routing()).toEqual({
      mode: "all",
      domains: [],
      automatic_route: false,
    });
    io.fetch = async () => {
      throw new Error("offline");
    };
    controller.state.lease = ready();
    await expect(controller.saveTraffic(emptyTraffic())).rejects.toThrow(
      "VPN_CLEANUP_PENDING",
    );
    expect(controller.snapshot().traffic).toEqual(traffic);
  });
  it("admits a pending device, blocks private features and activates a freed slot without OTP", async () => {
    const { controller, io } = fixture();
    io.appVersion = "0.5.0";
    delete controller.state.session;
    let pending = true;
    let full = true;
    let logins = 0;
    const paths: string[] = [];
    io.fetch = async (input, options = {}) => {
      const path = new URL(String(input)).pathname;
      paths.push(path);
      const headers = new Headers(options.headers);
      if (headers.has("Authorization"))
        expect(headers.get("X-PrettyLisaVPN-App-Version")).toBe("0.5.0");
      if (path === "/auth/verify-otp") {
        logins++;
        expect(JSON.parse(String(options.body)).allow_device_management).toBe(
          true,
        );
        return Response.json({
          session_id: id,
          access_token: "access",
          refresh_token: "refresh",
          device: { id, status: "PENDING" },
        });
      }
      if (path === "/version")
        return Response.json({ application_version: "0.45.0" });
      if (path === "/me")
        return Response.json({
          id,
          email: "test@example.com",
          plan: "PLATINUM",
          active_device_count: 5,
          device_limit_reached: pending,
        });
      if (path === "/devices/activate") {
        if (full)
          return Response.json(
            { error: { code: "device_limit_reached" } },
            { status: 409 },
          );
        pending = false;
        return Response.json({ id, status: "ACTIVE" });
      }
      if (path === "/devices") return Response.json([]);
      if (options.method === "DELETE") {
        full = false;
        return Response.json({ status: "revoked" });
      }
      if (path === "/vpn/countries") return Response.json({ countries: [] });
      throw new Error("Unexpected request " + path);
    };
    await controller.login("test@example.com", "123456");
    expect(controller.snapshot()).toMatchObject({
      signedIn: true,
      deviceLimitReached: true,
    });
    expect(paths).not.toContain("/vpn/countries");
    await expect(controller.connect("AUTO")).rejects.toThrow(
      "DEVICE_LIMIT_REACHED",
    );
    await expect(controller.billingPortal()).rejects.toThrow(
      "DEVICE_LIMIT_REACHED",
    );
    await expect(controller.billing()).rejects.toThrow("DEVICE_LIMIT_REACHED");
    await expect(
      controller.support({
        request_id: id,
        subject: "test",
        description: "test",
        reply_email: "test@example.com",
        images: [],
        includeDiagnostics: false,
        language: "en",
      }),
    ).rejects.toThrow("DEVICE_LIMIT_REACHED");
    await expect(controller.devices()).resolves.toEqual([]);
    expect(controller.snapshot().deviceLimitReached).toBe(true);
    await controller.revokeDevice("22222222-2222-4222-8222-222222222222");
    expect(controller.snapshot().deviceLimitReached).toBe(false);
    expect(paths).toContain("/vpn/countries");
    expect(logins).toBe(1);
  });
  it("retains the pending gate when profile loading fails and allows local cleanup offline", async () => {
    const { controller, io } = fixture();
    controller.state.session!.device = { id, status: "PENDING" };
    io.fetch = async () => {
      throw new Error("offline");
    };
    await expect(controller.refreshAccount()).rejects.toThrow("NETWORK_ERROR");
    expect(controller.snapshot().deviceLimitReached).toBe(true);
    await expect(controller.connect("AUTO")).rejects.toThrow(
      "DEVICE_LIMIT_REACHED",
    );
    await controller.forgetLocalSession();
    expect(controller.snapshot().signedIn).toBe(false);
    expect(io.clear).toHaveBeenCalledOnce();
  });
  it("reports the product version only on authenticated API requests, never tunnel probes", async () => {
    const { controller, io, calls } = fixture();
    io.appVersion = "0.4.1";
    await controller.connect("AUTO");
    const apiCalls = calls.filter((call) => !call.path.endsWith("/probe"));
    expect(apiCalls.length).toBeGreaterThan(0);
    for (const call of apiCalls) {
      expect(call.options.credentials).toBe("omit");
      expect(
        new Headers(call.options.headers).get("X-PrettyLisaVPN-App-Version"),
      ).toBe("0.4.1");
    }
    for (const call of calls.filter((call) => call.path.endsWith("/probe"))) {
      expect(call.options.credentials).toBe("omit");
      expect(
        new Headers(call.options.headers).has("X-PrettyLisaVPN-App-Version"),
      ).toBe(false);
    }
  });
  it("rechecks transaction errors with real egress proof without restarting a healthy proxy", async () => {
    const { controller, io, calls } = fixture();
    await controller.connect("AUTO");
    await controller.fail(new Error("PROXY_NETWORK_ERROR"));
    const previous = calls.length;
    await controller.checkProxy();
    expect(controller.snapshot()).toMatchObject({
      phase: "CONNECTED",
      error: null,
      ip: "81.31.245.143",
    });
    expect(calls.slice(previous).map((call) => call.path)).toEqual([
      "/vpn/sessions/" + id + "/probe",
    ]);
    expect(io.apply).toHaveBeenCalledTimes(2);
    expect(io.clear).not.toHaveBeenCalled();
  });
  it.each([
    "NETWORK_ERROR",
    "EGRESS_MISMATCH",
    "PROXY_CONTROL_LOST",
    "VPN_SESSION_EXPIRED",
  ])(
    "keeps a genuine %s visible after a proxy error and recovers on the next successful check",
    async (code) => {
      const { controller, io } = fixture();
      await controller.connect("AUTO");
      const fetch = io.fetch;
      if (code === "NETWORK_ERROR")
        io.fetch = async () => {
          throw new Error("offline");
        };
      if (code === "EGRESS_MISMATCH")
        io.fetch = async () =>
          Response.json({ verified: true, ip: "5.181.49.183" });
      if (code === "PROXY_CONTROL_LOST")
        vi.mocked(io.verify).mockRejectedValueOnce(new Error(code));
      if (code === "VPN_SESSION_EXPIRED")
        controller.state.lease!.expires_at = new Date(0).toISOString();
      await controller.checkProxy();
      expect(controller.snapshot()).toMatchObject({
        phase: "FAILED",
        error: code,
        ip: null,
      });
      // Preserve the existing proxy policy; never fall back to DIRECT on error.
      expect(io.clear).not.toHaveBeenCalled();
      io.fetch = fetch;
      controller.state.lease!.expires_at = ready().expires_at;
      await controller.tick();
      expect(controller.snapshot()).toMatchObject({
        phase: "CONNECTED",
        error: null,
      });
    },
  );
  it("ignores queued proxy errors after disconnect and before a lease is ready", async () => {
    const { controller, io } = fixture();
    await controller.checkProxy();
    controller.state.wanted = true;
    await controller.checkProxy();
    expect(io.fetch).not.toHaveBeenCalled();
    await controller.connect("AUTO");
    await controller.disconnect();
    vi.mocked(io.fetch).mockClear();
    await controller.checkProxy();
    expect(io.fetch).not.toHaveBeenCalled();
    expect(controller.snapshot()).toMatchObject({
      phase: "DISCONNECTED",
      error: null,
    });
  });
  it("does not report an in-flight probe error after the user cancels", async () => {
    const { controller, io } = fixture();
    await controller.connect("AUTO");
    io.fetch = async () => {
      controller.cancel();
      throw new Error("offline");
    };
    await controller.checkProxy();
    expect(controller.snapshot().error).toBeNull();
  });
  it("validates device responses and can recover after a malformed list", async () => {
    const { controller, io } = fixture();
    io.fetch = async () => Response.json({ devices: [] });
    await expect(controller.devices()).rejects.toThrow("INVALID_RESPONSE");
    expect(controller.snapshot().signedIn).toBe(true);
    io.fetch = async (url, options) => {
      expect(new URL(String(url)).pathname).toBe("/devices");
      expect(new Headers(options?.headers).get("Authorization")).toBe(
        "Bearer test-access",
      );
      return Response.json([]);
    };
    await expect(controller.devices()).resolves.toEqual([]);
  });
  it("admits a real DEMO account using a stable hashed profile identity without email", async () => {
    const { controller, io, saved } = fixture();
    delete controller.state.session;
    const keys: string[] = [];
    io.fetch = async (url, options = {}) => {
      const path = new URL(String(url)).pathname;
      if (path === "/auth/demo") {
        const body = JSON.parse(String(options.body));
        expect(body.platform).toBe("CHROME_EXTENSION");
        expect(body.device_key).toMatch(/^[a-f0-9]{64}$/);
        expect(body).not.toHaveProperty("email");
        keys.push(body.device_key);
        return Response.json({
          session_id: id,
          access_token: "guest-access",
          refresh_token: "guest-refresh",
        });
      }
      if (path === "/version")
        return Response.json({ application_version: "0.41.0" });
      if (path === "/me")
        return Response.json({
          id,
          email: null,
          plan: "DEMO",
          active_device_count: 1,
          entitlements: { free_seconds_usable: 900 },
        });
      if (path === "/vpn/countries") return Response.json({ countries: [] });
      return Response.json({});
    };
    await controller.demo();
    expect(controller.snapshot()).toMatchObject({
      signedIn: true,
      account: { email: null, plan: "DEMO" },
    });
    expect(saved()?.session?.refresh_token).toBe("guest-refresh");
    const restored = new Controller(io);
    await restored.init();
    expect(restored.snapshot().account?.plan).toBe("DEMO");
    await restored.logout();
    await restored.demo();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    await expect(restored.demo()).rejects.toThrow("ALREADY_SIGNED_IN");
  });
  it("does not invent a DEMO session when admission is disabled", async () => {
    const { controller, io, saved } = fixture();
    delete controller.state.session;
    io.fetch = async () =>
      Response.json({ error: { code: "DEMO_UNAVAILABLE" } }, { status: 503 });
    await expect(controller.demo()).rejects.toThrow("DEMO_UNAVAILABLE");
    expect(controller.snapshot().signedIn).toBe(false);
    expect(saved()?.session).toBeUndefined();
  });
  it("requires real egress proof and actual browser ownership before connected", async () => {
    const { controller, io, calls } = fixture();
    await controller.connect("NL");
    expect(controller.snapshot().phase).toBe("CONNECTED");
    expect(io.apply).toHaveBeenCalledWith(ready().configuration!.proxy!, {
      mode: "all",
      domains: [],
      automatic_route: false,
    });
    expect(io.verify).toHaveBeenCalledTimes(3);
    expect(calls.some((c) => c.path.endsWith("/probe"))).toBe(true);
    expect(
      calls.every(
        (c) =>
          new Headers(c.options.headers).get("X-PrettyLisaVPN-Proxy-IP") ===
          "1",
      ),
    ).toBe(true);
    expect(
      calls
        .filter((c) => c.path.endsWith("/probe"))
        .every((c) => c.origin === "https://prettylisavpn.com"),
    ).toBe(true);
    expect(
      calls
        .filter((c) => !c.path.endsWith("/probe"))
        .every((c) => c.origin === "https://api.prettylisavpn.com"),
    ).toBe(true);
    const visible = JSON.stringify(controller.snapshot());
    for (const secret of [
      "test-access",
      "test-refresh",
      ready().configuration!.proxy!.password,
    ])
      expect(visible).not.toContain(secret);
  });
  it("keeps proxy enforcement on egress mismatch and never says connected", async () => {
    const { controller, io } = fixture();
    const fetch = io.fetch;
    io.fetch = async (url, options) =>
      String(url).includes("/probe")
        ? Response.json({ verified: false, ip: "1.1.1.1" })
        : fetch(url, options);
    await controller.connect("NL").catch((e) => controller.fail(e));
    expect(controller.snapshot().phase).toBe("FAILED");
    expect(controller.snapshot().ip).toBeNull();
    expect(io.clear).not.toHaveBeenCalled();
  });
  it("restores existing browser policy and waits for confirmed server removal", async () => {
    const { controller, io, saved } = fixture();
    await controller.connect("AUTO");
    await controller.disconnect();
    expect(io.clear).toHaveBeenCalledOnce();
    expect(controller.snapshot()).toMatchObject({
      phase: "DISCONNECTED",
      cleanupPending: false,
    });
    expect(saved()?.lease).toBeUndefined();
  });
  it("preserves an uncertain allocation UUID across a service worker restart", async () => {
    const { controller, io, calls, saved } = fixture();
    const fetch = io.fetch;
    io.fetch = async (url, options) => {
      if (new URL(String(url)).pathname === "/vpn/sessions")
        throw new Error("network unavailable");
      return fetch(url, options);
    };
    await expect(controller.connect("NL")).rejects.toThrow("NETWORK_ERROR");
    const request = saved()?.pending;
    expect(request).toBeDefined();
    io.fetch = fetch;
    const recovered = new Controller(io);
    await recovered.init();
    await recovered.disconnect();
    const retried = calls.find((c) => c.path === "/vpn/sessions");
    expect(new Headers(retried?.options.headers).get("Idempotency-Key")).toBe(
      request!.id,
    );
    expect(recovered.snapshot().cleanupPending).toBe(false);
  });
  it("keeps cleanup pending on an API outage without trapping browser traffic", async () => {
    const { controller, io } = fixture();
    await controller.connect("NL");
    io.fetch = async () => {
      throw new Error("offline");
    };
    await controller.disconnect();
    expect(io.clear).toHaveBeenCalledOnce();
    expect(controller.snapshot()).toMatchObject({
      phase: "DISCONNECTED",
      cleanupPending: true,
    });
  });
  it("forgets stale connected state until a new probe after suspension", async () => {
    const { controller, io } = fixture();
    await controller.connect("NL");
    const restored = new Controller(io);
    await restored.init();
    expect(restored.snapshot().phase).toBe("VERIFYING");
    await restored.tick();
    expect(restored.snapshot().phase).toBe("CONNECTED");
  });
  it("clears proxy policy when browser restart clears session-only credentials", async () => {
    const { io } = fixture();
    const controller = new Controller(io);
    await controller.init();
    expect(io.clear).toHaveBeenCalledOnce();
    expect(controller.snapshot().signedIn).toBe(false);
  });
  it("restores access to sign-in after definitive device revocation", async () => {
    const { controller, io, saved } = fixture();
    await controller.connect("NL");
    io.fetch = async () =>
      Response.json({ error: { code: "device_revoked" } }, { status: 403 });
    await expect(controller.tick()).rejects.toThrow("SIGN_IN_REQUIRED");
    expect(io.clear).toHaveBeenCalledOnce();
    expect(controller.snapshot().signedIn).toBe(false);
    expect(saved()?.session).toBeUndefined();
    expect(saved()?.lease).toBeUndefined();
  });
  it("recovers failed proxy verification when the network returns", async () => {
    const { controller, io } = fixture();
    await controller.connect("NL");
    await controller.fail(new Error("NETWORK_ERROR"));
    await controller.tick();
    expect(io.apply).toHaveBeenCalledTimes(4);
    expect(controller.snapshot().phase).toBe("CONNECTED");
  });
  it("does not turn an invalid OTP into an expired-session error", async () => {
    const { controller, io } = fixture();
    delete controller.state.session;
    io.fetch = async () =>
      Response.json({ error: { code: "invalid_otp" } }, { status: 401 });
    await expect(
      controller.login("test@example.com", "123456"),
    ).rejects.toThrow("INVALID_OTP");
    expect(io.clear).not.toHaveBeenCalled();
  });
});
describe("proxy credential boundaries", () => {
  const proxy = ready().configuration!.proxy!;
  it("never sends proxy credentials to website or unrelated proxy challenges", () => {
    const challenge = {
      isProxy: true,
      challenger: { host: proxy.host, port: proxy.port },
      realm: "PrettyLisaVPN",
    };
    expect(proxyAuth(challenge, proxy)).toBe(true);
    expect(proxyAuth({ ...challenge, isProxy: false }, proxy)).toBe(false);
    expect(
      proxyAuth(
        {
          ...challenge,
          challenger: { host: "attacker.example", port: proxy.port },
        },
        proxy,
      ),
    ).toBe(false);
    expect(proxyAuth({ ...challenge, realm: "other" }, proxy)).toBe(false);
  });
  it("requires encrypted first-party proxy configuration and matching lease credentials", () => {
    for (const changed of [
      { scheme: "http" },
      { host: "attacker.example" },
      { port: 80 },
      { username: "wrong" },
    ]) {
      const value = ready();
      Object.assign(value.configuration!.proxy!, changed);
      expect(() => validateLease(value)).toThrow("UNSUPPORTED_CONFIGURATION");
    }
  });
  it("has no direct fallback and detects a competing extension", () => {
    const value = proxySettings(proxy);
    expect(value.rules?.bypassList).toEqual([
      "<-loopback>",
      "api-a.prettylisavpn.com",
      "api-b.prettylisavpn.com",
      "api.prettylisavpn.com",
    ]);
    expect(JSON.stringify(value)).not.toContain("DIRECT");
    expect(
      controlsProxy(
        { levelOfControl: "controlled_by_other_extensions", value },
        proxy,
      ),
    ).toBe(false);
    expect(
      controlsProxy(
        { levelOfControl: "controlled_by_this_extension", value },
        proxy,
      ),
    ).toBe(true);
  });
  it("accepts an advertised public exit IP with HTTPS and rejects private or unrelated IPs", () => {
    const value = ready();
    value.configuration!.proxy!.host = "81.31.245.143";
    expect(validateLease(value)).toEqual(value);
    for (const host of [
      "5.181.49.183",
      "127.0.0.1",
      "10.0.0.1",
      "100.64.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "198.18.0.1",
      "203.0.113.1",
      "224.0.0.1",
      "999.1.1.1",
      "081.31.245.143",
    ]) {
      value.configuration!.proxy!.host = host;
      if (host !== "5.181.49.183")
        value.configuration!.expected_egress_ips = [host];
      expect(() => validateLease(value)).toThrow("UNSUPPORTED_CONFIGURATION");
    }
  });
});

describe("browser native transports and foreground interruption", () => {
  it.each(methods)(
    "uses the country API contract for $id",
    async ({ id: method }) => {
      const { controller, io } = fixture();
      controller.state.method = method;
      controller.state.nativeAvailable = true;
      let countryQuery: string | null | undefined;
      io.fetch = async (input) => {
        const url = new URL(String(input));
        if (url.pathname === "/version")
          return Response.json({ application_version: "1.4.0" });
        if (url.pathname === "/me")
          return Response.json({ id, email: null, plan: "DEMO" });
        if (url.pathname === "/vpn/countries") {
          countryQuery = url.searchParams.get("method");
          // The live endpoint accepts only the optional HTTPS-proxy selector.
          // Native clients use the same unfiltered country endpoint as Android.
          if (countryQuery !== null && countryQuery !== "https_proxy")
            return Response.json({ code: "validation_error" }, { status: 422 });
          return Response.json({
            countries: [{ country_code: "NL", available: true, quality: 98 }],
          });
        }
        throw Error("UNEXPECTED_REQUEST");
      };
      await controller.refreshAccount();
      expect(countryQuery).toBe(
        method === "https_proxy" ? "https_proxy" : null,
      );
      expect(controller.snapshot().countries).toEqual([
        { country_code: "NL", available: true, quality: 98 },
      ]);
      expect(controller.snapshot().signedIn).toBe(true);
    },
  );
  const key = "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
  function nativeFixture() {
    const f = fixture();
    f.io.native = {
      available: vi.fn(async () => true),
      identity: vi.fn(async (seed) => seed),
      keys: vi.fn(async () => ({ publicKey: key, privateKey: key })),
      start: vi.fn(async () => ({
        scheme: "http" as const,
        host: "127.0.0.1",
        port: 45678,
        username: "a".repeat(32),
        password: "b".repeat(64),
      })),
      renew: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
    };
    f.controller.state.method = "wireguard_relay";
    f.controller.state.backend = "1.4.0-dev.123+gabcdef";
    const original = f.io.fetch;
    f.io.fetch = async (...args) => {
      const response = await original(...args);
      const data = await response.json();
      if (data?.method)
        return Response.json({
          ...data,
          method: "wireguard_relay",
          configuration:
            data.status === "READY"
              ? {
                  endpoint: "8.8.8.8:25000",
                  address: "172.30.1.2/32",
                  server_public_key: key,
                  expected_egress_ips: ["81.31.245.143"],
                }
              : undefined,
        });
      return Response.json(data);
    };
    return f;
  }
  it.each(["network", "admission", "setup", "allocation"])(
    "selects a working checked method after %s failure",
    async (failure) => {
      const { controller, io } = nativeFixture();
      controller.state.selectedMethods = ["wireguard", "https_proxy"];
      const attempted: string[] = [],
        countries: string[] = [],
        keys: string[] = [];
      let closed = true;
      let method = "wireguard";
      const lease = () => ({
        ...ready(),
        method,
        status: closed ? "CLOSED" : "READY",
        configuration:
          method === "https_proxy"
            ? ready().configuration
            : {
                endpoint: "8.8.8.8:51820",
                address: "172.30.1.2/32",
                server_public_key: key,
                expected_egress_ips: ["81.31.245.143"],
              },
      });
      io.fetch = vi.fn(async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/current")) return Response.json(null);
        if (path === "/vpn/sessions" && options.method === "POST") {
          expect(
            closed || (failure === "allocation" && keys.length === 1),
          ).toBe(true);
          const body = JSON.parse(options.body as string);
          method = body.method;
          attempted.push(method);
          countries.push(body.country);
          keys.push(new Headers(options.headers).get("Idempotency-Key")!);
          if (failure === "admission" && method === "wireguard")
            return Response.json(
              { error: { code: "vpn_no_available_node" } },
              { status: 503 },
            );
          closed = false;
          if (failure === "allocation" && keys.length === 1)
            throw TypeError("response lost after allocation");
        }
        if (options.method === "DELETE") closed = true;
        if (path.endsWith("/probe")) {
          if (method === "wireguard") throw TypeError("unreachable");
          return Response.json({ verified: true, ip: "81.31.245.143" });
        }
        if (
          failure === "setup" &&
          method === "wireguard" &&
          options.method !== "DELETE"
        )
          return Response.json({
            ...lease(),
            status: "REVOKING",
            code: "VPN_ENGINE_UNAVAILABLE",
          });
        return Response.json(lease());
      });
      await controller.connect("DE");
      expect(attempted).toEqual(
        failure === "allocation"
          ? ["wireguard", "wireguard", "https_proxy"]
          : ["wireguard", "https_proxy"],
      );
      expect(countries).toEqual(attempted.map(() => "DE"));
      if (failure === "allocation") expect(keys[0]).toBe(keys[1]);
      expect(new Set(keys).size).toBe(2);
      if (failure === "network" || failure === "setup")
        expect(
          vi
            .mocked(io.fetch)
            .mock.calls.filter(([input]) => String(input).endsWith("/current")),
        ).toHaveLength(1);
      expect(controller.snapshot()).toMatchObject({
        phase: "CONNECTED",
        method: "https_proxy",
      });
      expect(controller.state.lastSuccessfulMethod).toBe("https_proxy");
      expect(io.clear).not.toHaveBeenCalled();
      expect(io.native!.stop).toHaveBeenCalled();
    },
  );
  it.each([
    "FREE_QUOTA_RESERVED",
    "RATE_LIMITED",
    "EGRESS_MISMATCH",
    "PROXY_CONTROL_LOST",
  ])("does not switch protocols to hide %s", async (code) => {
    const { controller, io } = nativeFixture();
    controller.state.selectedMethods = ["wireguard", "https_proxy"];
    let posts = 0;
    io.fetch = async (input, options = {}) => {
      if (String(input).endsWith("/current")) return Response.json(null);
      if (options.method === "POST") posts++;
      return Response.json({ error: { code } }, { status: 409 });
    };
    await expect(controller.connect("AUTO")).rejects.toThrow(code);
    expect(posts).toBe(1);
  });
  it.each(["request", "poll pause"])(
    "bounds admission plus stalled provisioning (%s) to one 10-second clock",
    async (stall) => {
      vi.useFakeTimers();
      try {
        const { controller, io } = nativeFixture();
        const original = io.fetch;
        if (stall === "poll pause") io.sleep = () => new Promise(() => {});
        io.fetch = async (input, options) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith("/current")) {
            await new Promise((resolve) => setTimeout(resolve, 4000));
            return Response.json(null);
          }
          if (options?.method === "POST") {
            await new Promise((resolve) => setTimeout(resolve, 3000));
            const response = await original(input, options);
            return Response.json({
              ...(await response.json()),
              status: "PROVISIONING",
            });
          }
          if (stall === "poll pause") {
            const response = await original(input, options);
            return Response.json({
              ...(await response.json()),
              status: "PROVISIONING",
            });
          }
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener(
              "abort",
              () => reject(Error("abort")),
              { once: true },
            );
          });
        };
        const outcome = expect(controller.connect("NL")).rejects.toThrow(
          "CONNECTION_TIMEOUT",
        );
        await vi.advanceTimersByTimeAsync(10000);
        await outcome;
        expect(controller.state.lease).toBeDefined();
        expect(controller.state.lastSuccessfulMethod).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    },
  );
  it("reset preserves checked methods and clears proven preference before reconnecting", async () => {
    const { controller } = nativeFixture();
    controller.state.selectedMethods = ["wireguard", "wireguard_relay"];
    controller.state.lastSuccessfulMethod = "wireguard_relay";
    const connect = vi.spyOn(controller, "connect").mockResolvedValue();
    await controller.resetMethods("DE");
    expect(controller.state.selectedMethods).toEqual([
      "wireguard",
      "wireguard_relay",
    ]);
    expect(controller.state.lastSuccessfulMethod).toBeUndefined();
    expect(connect).toHaveBeenCalledWith("DE");
  });
  it("does not hide three consecutive AUTO attempts behind one checked method", async () => {
    const { controller, io, calls } = fixture();
    controller.state.selectedMethods = ["https_proxy"];
    const original = io.fetch;
    io.fetch = async (input, options) => {
      if (String(input).includes("/probe")) throw TypeError("offline");
      return original(input, options);
    };
    await expect(controller.connect("AUTO")).rejects.toThrow("NETWORK_ERROR");
    expect(
      calls.filter(
        (c) => c.path === "/vpn/sessions" && c.options.method === "POST",
      ),
    ).toHaveLength(1);
  });
  it("stops fallback after eight seconds of uncertain cleanup, preserving its lease", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = nativeFixture();
      controller.state.selectedMethods = ["wireguard_relay", "https_proxy"];
      controller.state.lastSuccessfulMethod = "wireguard_relay";
      const original = io.fetch;
      let posts = 0;
      io.fetch = async (input, options) => {
        if (String(input).includes("/probe")) throw TypeError("offline");
        if (options?.method === "POST") posts++;
        if (options?.method === "DELETE")
          return new Promise((_resolve, reject) => {
            options.signal?.addEventListener(
              "abort",
              () => reject(Error("aborted")),
              { once: true },
            );
          });
        return original(input, options);
      };
      const outcome = expect(controller.connect("NL")).rejects.toThrow(
        "VPN_CLEANUP_PENDING",
      );
      await vi.advanceTimersByTimeAsync(8000);
      await outcome;
      expect(posts).toBe(1);
      expect(controller.state.lease).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it("does not reconnect after the user cancels a reset during cleanup", async () => {
    const { controller } = fixture();
    const connect = vi.spyOn(controller, "connect").mockResolvedValue();
    vi.spyOn(controller, "disconnect").mockImplementation(async () => {
      controller.cancel();
      controller.cancel();
    });
    await controller.resetMethods("AUTO");
    expect(connect).not.toHaveBeenCalled();
  });
  it("never silently uses HTTPS when only native methods are checked and host is absent", async () => {
    const { controller, io } = fixture();
    controller.state.selectedMethods = ["wireguard"];
    await expect(controller.connect("AUTO")).rejects.toThrow(
      "NATIVE_UNAVAILABLE",
    );
    expect(io.fetch).not.toHaveBeenCalled();
  });
  it.each(["pending", "cancel"])(
    "does not try another protocol during %s cleanup",
    async (mode) => {
      const { controller, io } = nativeFixture();
      controller.state.selectedMethods = ["wireguard_relay", "https_proxy"];
      controller.state.lastSuccessfulMethod = "wireguard_relay";
      const original = io.fetch;
      let posts = 0;
      io.fetch = async (input, options = {}) => {
        if (String(input).includes("/probe")) throw TypeError("unreachable");
        if (options.method === "POST") posts++;
        if (options.method === "DELETE") {
          if (mode === "cancel") controller.cancel();
          const r = await original(input, {});
          const data = await r.json();
          return Response.json({
            ...data,
            status: mode === "cancel" ? "CLOSED" : "REVOKING",
          });
        }
        return original(input, options);
      };
      if (mode === "pending")
        await expect(controller.connect("AUTO")).rejects.toThrow(
          "VPN_CLEANUP_PENDING",
        );
      else await controller.connect("AUTO");
      expect(controller.state.lastSuccessfulMethod).toBe("wireguard_relay");
      expect(posts).toBe(1);
      expect(io.clear).not.toHaveBeenCalled();
    },
  );
  it.each([true, false])(
    "allows a cold proof longer than four seconds within one eight-second budget (succeeds: %s)",
    async (succeeds) => {
      vi.useFakeTimers();
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockImplementation((ms) => {
          const abort = new AbortController();
          setTimeout(() => abort.abort(), ms);
          return abort.signal;
        });
      try {
        const { controller, io } = nativeFixture();
        const original = io.fetch;
        let attempts = 0;
        io.fetch = async (input, options) => {
          if (String(input).includes("/probe")) {
            attempts++;
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, succeeds ? 6000 : 20000);
              options?.signal?.addEventListener(
                "abort",
                () => {
                  clearTimeout(timer);
                  reject(Error("aborted"));
                },
                { once: true },
              );
            });
          }
          return original(input, options);
        };
        const connected = controller.connect("AUTO");
        const outcome = succeeds
          ? expect(connected).resolves.toBeUndefined()
          : expect(connected).rejects.toThrow("NETWORK_ERROR");
        await vi.advanceTimersByTimeAsync(8000);
        await outcome;
        expect(attempts).toBe(1);
        expect(controller.snapshot().phase === "CONNECTED").toBe(succeeds);
      } finally {
        timeout.mockRestore();
        vi.useRealTimers();
      }
    },
  );
  it("bounds resumed native startup and proof to the same ten seconds as a foreground attempt", async () => {
    vi.useFakeTimers();
    try {
      const { controller, io } = nativeFixture();
      await controller.connect("NL");
      delete controller.state.nativeProxy;
      controller.state.phase = "VERIFYING";
      io.native!.start = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 7000));
        return {
          scheme: "http" as const,
          host: "127.0.0.1",
          port: 45678,
          username: "a".repeat(32),
          password: "b".repeat(64),
        };
      });
      const original = io.fetch;
      io.fetch = async (input, options) => {
        if (String(input).includes("/probe"))
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener(
              "abort",
              () => reject(Error("aborted")),
              { once: true },
            );
          });
        return original(input, options);
      };
      const outcome = expect(controller.tick()).rejects.toThrow(
        "CONNECTION_TIMEOUT",
      );
      await vi.advanceTimersByTimeAsync(10000);
      await outcome;
      expect(controller.snapshot().phase).not.toBe("CONNECTED");
      expect(io.clear).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("provisions the selected method with the matching key and verifies real egress", async () => {
    const { controller, io, calls, saved } = nativeFixture();
    await controller.connect("AUTO");
    expect(
      JSON.parse(
        calls.find((c) => c.path === "/vpn/sessions")!.options.body as string,
      ),
    ).toMatchObject({ method: "wireguard_relay", public_key: key });
    expect(io.native!.start).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "WIREGUARD",
        secret: key,
        server: "8.8.8.8",
        port: 25000,
      }),
      expect.any(Number),
      expect.any(AbortSignal),
    );
    expect(io.apply).toHaveBeenCalledWith(
      expect.objectContaining({ scheme: "http", host: "127.0.0.1" }),
      expect.objectContaining({ automatic_route: false }),
    );
    expect(controller.snapshot().phase).toBe("CONNECTED");
    expect(JSON.stringify(controller.snapshot())).not.toContain(key);
    expect(saved()?.nativeKey).toBe(key);
    await controller.tick();
    expect(io.native!.renew).toHaveBeenCalled();
    await controller.disconnect();
    expect(io.native!.stop).toHaveBeenCalled();
    expect(saved()?.nativeKey).toBeUndefined();
    expect(saved()?.nativeProxy).toBeUndefined();
  });
  it("does not send native credentials to an older backend or lose the signed-in session", async () => {
    const { controller, calls } = nativeFixture();
    controller.state.backend = "1.3.0-dev.123+gabcdef";
    await expect(controller.connect("AUTO")).rejects.toThrow(
      "NATIVE_SERVICE_UNAVAILABLE",
    );
    expect(calls).toHaveLength(0);
    expect(controller.snapshot().signedIn).toBe(true);
  });
  it("never reports connected from native startup alone", async () => {
    const { controller, io } = nativeFixture();
    const original = io.fetch;
    io.fetch = async (...args) =>
      String(args[0]).includes("/probe?")
        ? Response.json({ verified: false, ip: "8.8.4.4" })
        : original(...args);
    await expect(controller.connect("AUTO")).rejects.toThrow("EGRESS_MISMATCH");
    expect(controller.snapshot()).toMatchObject({
      phase: "FAILED",
      error: "EGRESS_MISMATCH",
    });
    expect(controller.snapshot().ip).toBeNull();
  });
  it("stops a cancelled native startup before applying Chrome proxy", async () => {
    const { controller, io } = nativeFixture();
    const start = io.native!.start;
    io.native!.start = async (...args) => {
      controller.cancel();
      return start(...args);
    };
    await controller.connect("AUTO");
    expect(io.native!.stop).toHaveBeenCalled();
    expect(io.apply).not.toHaveBeenCalled();
  });
  it("interrupts an unreachable egress probe without cancelling the lease or setting a support error", async () => {
    const { controller, io } = fixture();
    const original = io.fetch;
    io.fetch = async (...args) => {
      if (!String(args[0]).includes("/probe?")) return original(...args);
      return new Promise<Response>((_, reject) =>
        args[1]!.signal!.addEventListener(
          "abort",
          () => reject(Error("aborted")),
          { once: true },
        ),
      );
    };
    const connecting = controller.connect("AUTO");
    const rejected = expect(connecting).rejects.toThrow("PROBE_INTERRUPTED");
    await vi.waitFor(() =>
      expect(controller.snapshot().phase).toBe("VERIFYING"),
    );
    controller.interruptProbe();
    await rejected;
    expect(controller.state.wanted).toBe(true);
    expect(controller.snapshot().error).toBeNull();
  });
});
