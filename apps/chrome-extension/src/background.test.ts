import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const controller = vi.hoisted(() => ({
  state: {
    phase: "DISCONNECTED",
    wanted: true,
    lease: {
      configuration: {
        proxy: {
          scheme: "https",
          host: "proxy-nl.prettylisavpn.com",
          port: 40001,
          username: "fixture",
          password: "fixture",
        },
      },
    },
  },
  init: vi.fn(async () => {}),
  tick: vi.fn(async () => {}),
  refreshAccount: vi.fn(async () => {}),
  checkProxy: vi.fn(async () => {}),
  cancel: vi.fn(),
  interruptProbe: vi.fn(),
  interruptAccountRefresh: vi.fn(),
  billing: vi.fn(async () => ({ available: true })),
  currentProxy: () => controller.state.lease.configuration.proxy,
  connect: vi.fn<(country: string) => Promise<void>>(async () => {}),
  disconnect: vi.fn(async () => {}),
  disconnectLocally: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
  snapshot: vi.fn(() => ({ phase: "DISCONNECTED" })),
  fail: vi.fn<(error: unknown) => Promise<void>>(async () => {}),
}));
vi.mock("./controller", () => ({
  Controller: class {
    constructor() {
      return controller;
    }
  },
}));
const event = () => ({ addListener: vi.fn<(callback: () => void) => void>() });
let proxyError: ReturnType<typeof event>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  controller.state.wanted = true;
  controller.state.phase = "DISCONNECTED";
  proxyError = event();
  vi.stubGlobal("chrome", {
    action: { openPopup: vi.fn(async () => {}) },
    tabs: { create: vi.fn() },
    storage: {
      local: { setAccessLevel: async () => {} },
      session: { setAccessLevel: async () => {} },
    },
    webRequest: {
      onAuthRequired: event(),
      onCompleted: event(),
      onErrorOccurred: event(),
    },
    alarms: { create: async () => {}, onAlarm: event() },
    runtime: {
      id: "fixture-extension",
      getURL: (path: string) => "chrome-extension://fixture-extension/" + path,
      getManifest: () => ({ version: "0.4.1" }),
      onStartup: event(),
      onInstalled: event(),
      onMessage: event(),
    },
    proxy: { settings: { onChange: event() }, onProxyError: proxyError },
  });
  await import("./background");
  await vi.waitFor(() =>
    expect(controller.refreshAccount).toHaveBeenCalledOnce(),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Installation popup", () => {
  const installed = (reason: chrome.runtime.OnInstalledReason) => {
    const listener = vi.mocked(chrome.runtime.onInstalled.addListener).mock
      .calls[0][0];
    listener({ reason });
  };
  it("opens the toolbar popup on first install without creating a tab", async () => {
    installed("install" as chrome.runtime.OnInstalledReason);
    await flush();
    expect(chrome.action.openPopup).toHaveBeenCalledOnce();
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
  it("quietly leaves the browser alone when popup opening is denied", async () => {
    vi.mocked(chrome.action.openPopup).mockRejectedValueOnce(
      Error("No active window"),
    );
    installed("install" as chrome.runtime.OnInstalledReason);
    await flush();
    expect(chrome.tabs.create).not.toHaveBeenCalled();
    expect(controller.fail).not.toHaveBeenCalled();
  });
  it("does not open anything on update", async () => {
    installed("update" as chrome.runtime.OnInstalledReason);
    await flush();
    expect(chrome.action.openPopup).not.toHaveBeenCalled();
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe("Chrome proxy-error events", () => {
  it("serves an account action without waiting for a stalled refresh or disconnecting VPN", async () => {
    let rejectRefresh!: (error: Error) => void;
    controller.refreshAccount.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectRefresh = reject;
        }),
    );
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock
      .calls[0][0];
    const sender = {
      id: chrome.runtime.id,
      url: chrome.runtime.getURL("popup.html"),
    };
    listener({ type: "refresh" }, sender, vi.fn());
    await vi.waitFor(() => expect(rejectRefresh).toBeDefined());
    controller.interruptAccountRefresh.mockImplementationOnce(() =>
      rejectRefresh(Error("REFRESH_INTERRUPTED")),
    );
    const response = vi.fn();
    listener({ type: "billing" }, sender, response);
    await vi.waitFor(() =>
      expect(response).toHaveBeenCalledWith({
        ok: true,
        value: { available: true },
      }),
    );
    expect(controller.cancel).not.toHaveBeenCalled();
    expect(controller.fail).not.toHaveBeenCalled();
  });
  it("starts a fresh connection without waiting for a stalled popup refresh", async () => {
    const original = { ...controller.state };
    Object.assign(controller.state, {
      wanted: false,
      lease: undefined,
      session: {},
    });
    let rejectRefresh!: (error: Error) => void;
    controller.refreshAccount.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectRefresh = reject;
        }),
    );
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock
      .calls[0][0];
    const sender = {
      id: chrome.runtime.id,
      url: chrome.runtime.getURL("popup.html"),
    };
    try {
      listener({ type: "refresh" }, sender, vi.fn());
      await vi.waitFor(() => expect(rejectRefresh).toBeDefined());
      controller.cancel.mockImplementationOnce(() =>
        rejectRefresh(Error("OPERATION_CANCELLED")),
      );
      listener({ type: "connect", country: "AUTO" }, sender, vi.fn());
      await vi.waitFor(() =>
        expect(controller.connect).toHaveBeenCalledWith("AUTO"),
      );
      expect(controller.cancel).toHaveBeenCalledOnce();
    } finally {
      Object.assign(controller.state, original);
    }
  });
  it("does not refresh the server after a cancelled background tick", async () => {
    let release!: () => void;
    controller.tick.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const alarm = vi.mocked(chrome.alarms.onAlarm.addListener).mock.calls[0][0];
    alarm({ name: "connection", scheduledTime: Date.now() });
    await vi.waitFor(() => expect(release).toBeDefined());
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock
      .calls[0][0];
    const response = vi.fn();
    listener(
      { type: "disconnect" },
      { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") },
      response,
    );
    release();
    await vi.waitFor(() => expect(response).toHaveBeenCalled());
    // Only the startup refresh and the new cleanup tick may refresh, not the cancelled tick.
    expect(controller.refreshAccount.mock.calls.length).toBeLessThanOrEqual(2);
  });
  it("does not interrupt verification when the popup requests an account refresh", async () => {
    controller.state.phase = "VERIFYING";
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock
      .calls[0][0];
    const response = vi.fn();
    controller.tick.mockClear();
    listener(
      { type: "refresh" },
      { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") },
      response,
    );
    await vi.waitFor(() => expect(response).toHaveBeenCalled());
    expect(controller.tick).not.toHaveBeenCalled();
    expect(controller.interruptProbe).not.toHaveBeenCalled();
  });
  it("cancels a connect still queued behind an earlier worker action", async () => {
    let release!: () => void;
    controller.checkProxy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    proxyError.addListener.mock.calls[0][0]();
    await vi.waitFor(() =>
      expect(controller.checkProxy).toHaveBeenCalledOnce(),
    );
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock
      .calls[0][0];
    const sender = {
      id: chrome.runtime.id,
      url: chrome.runtime.getURL("popup.html"),
    };
    const connected = vi.fn(),
      disconnected = vi.fn();
    listener({ type: "connect", country: "AUTO" }, sender, connected);
    listener({ type: "disconnect" }, sender, disconnected);
    expect(controller.cancel).toHaveBeenCalledOnce();
    release();
    await vi.waitFor(() =>
      expect(controller.disconnectLocally).toHaveBeenCalledOnce(),
    );
    expect(controller.connect).not.toHaveBeenCalled();
    expect(connected).toHaveBeenCalled();
    expect(disconnected).toHaveBeenCalled();
  });
  it.each(["onCompleted", "onErrorOccurred"] as const)(
    "releases the authentication guard on %s without retaining destinations",
    async (eventName) => {
      const authenticate = vi.mocked(
        chrome.webRequest.onAuthRequired.addListener,
      ).mock.calls[0][0];
      const finish = vi.mocked(chrome.webRequest[eventName].addListener).mock
        .calls[0][0];
      const details = (requestId: string) =>
        ({
          requestId,
          isProxy: true,
          challenger: { host: "proxy-nl.prettylisavpn.com", port: 40001 },
          realm: "PrettyLisaVPN",
        }) as chrome.webRequest.OnAuthRequiredDetails;
      for (let i = 0; i < 1030; i++) {
        const respond = vi.fn();
        authenticate(details(String(i)), respond);
        await Promise.resolve();
        expect(respond).toHaveBeenCalledWith({
          authCredentials: { username: "fixture", password: "fixture" },
        });
        finish({
          ...details(String(i)),
          fromCache: false,
          error: "net::ERR_FAILED",
        });
      }
      const respond = vi.fn();
      authenticate(details("pending"), respond);
      await flush();
      respond.mockClear();
      authenticate(details("pending"), respond);
      await flush();
      expect(respond).toHaveBeenCalledWith({ cancel: true });
    },
  );
  it("coalesces events during verification, including errors from the probe itself", async () => {
    let finish!: () => void;
    controller.checkProxy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const emit = proxyError.addListener.mock.calls[0][0];
    emit();
    emit();
    await vi.waitFor(() =>
      expect(controller.checkProxy).toHaveBeenCalledOnce(),
    );
    emit();
    await flush();
    expect(controller.checkProxy).toHaveBeenCalledOnce();
    expect(controller.fail).not.toHaveBeenCalled();
    finish();
    await flush();
    emit();
    await vi.waitFor(() =>
      expect(controller.checkProxy).toHaveBeenCalledTimes(2),
    );
  });
  it("ignores events while disconnected", async () => {
    controller.state.wanted = false;
    proxyError.addListener.mock.calls[0][0]();
    await flush();
    expect(controller.checkProxy).not.toHaveBeenCalled();
    expect(controller.fail).not.toHaveBeenCalled();
  });
  it("allows another check after an unexpected verification failure", async () => {
    const error = new Error("STORAGE_ERROR");
    controller.checkProxy.mockRejectedValueOnce(error);
    const emit = proxyError.addListener.mock.calls[0][0];
    emit();
    await vi.waitFor(() => expect(controller.fail).toHaveBeenCalledWith(error));
    emit();
    await vi.waitFor(() =>
      expect(controller.checkProxy).toHaveBeenCalledTimes(2),
    );
  });
});
