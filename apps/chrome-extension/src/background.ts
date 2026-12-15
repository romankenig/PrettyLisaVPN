import { validateMessageUrl } from "./messages";
import { installationIdentity } from "./installation";
import { portalEntryURL } from "./billing";
import { NativeBridge } from "./native";
import { rememberInitialCountry } from "./checkout";
import { languageCode } from "./i18n";
import { Controller } from "./controller";
import { applyProxy, clearProxy, verifyProxy } from "./browser";
import { errorCode, proxyAuth } from "./model";
import { stateStorage } from "./storage";
import { supportStore } from "./supportStorage";
import type { SupportInput } from "./support";
import type { TrafficSelection } from "../../../packages/client-routing/traffic";
import { createApiFailover } from "../../../packages/client-routing/apiFailover";
import { API } from "./model";

const storage = stateStorage(chrome.storage.local, chrome.storage.session);

let foregroundPending = 0;
const native = new NativeBridge();
const apiFetch = createApiFailover((input, init) => fetch(input, init), API, {
  read: async () => {
    const value = (await chrome.storage.local.get("apiOrigin")).apiOrigin;
    return typeof value === "string" ? value : null;
  },
  write: async (origin) => {
    await chrome.storage.local.set({ apiOrigin: origin });
  },
});
const controller = new Controller({
  native,
  componentRequired: true,
  foregroundPending: () => foregroundPending > 0,
  supportStore,
  appVersion: chrome.runtime.getManifest().version,
  load: storage.load,
  save: async (value) => {
    await storage.save(value);
    await chrome.action.setBadgeText({
      text:
        value.phase === "CONNECTED"
          ? "ON"
          : value.phase === "FAILED"
            ? "!"
            : "",
    });
    await chrome.action.setBadgeBackgroundColor({
      color: value.phase === "CONNECTED" ? "#51d6ca" : "#c82b28",
    });
  },
  installation: installationIdentity(chrome.storage.local, native, true),
  apply: applyProxy,
  clear: clearProxy,
  verify: verifyProxy,
  fetch: apiFetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
const ready = (async () => {
  await chrome.storage.local.setAccessLevel({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  await chrome.storage.session.setAccessLevel({
    accessLevel: "TRUSTED_CONTEXTS",
  });
  await controller.init();
  void rememberInitialCountry(
    chrome.storage.local,
    fetch,
    () =>
      controller.state.phase === "DISCONNECTED" &&
      !controller.state.wanted &&
      !controller.state.lease,
  );
  await chrome.alarms.create("connection", { periodInMinutes: 0.5 });
})();
let queue: Promise<unknown> = ready;
let cancellationGeneration = 0;
function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const generation = cancellationGeneration;
  const task = queue.then(() => {
    if (generation !== cancellationGeneration)
      throw Error("OPERATION_CANCELLED");
    return operation();
  });
  queue = task.catch(() => undefined);
  return task;
}
function background(operation: () => Promise<unknown>) {
  return enqueue(async () => {
    try {
      await operation();
    } catch (error) {
      if (
        ![
          "PROBE_INTERRUPTED",
          "OPERATION_CANCELLED",
          "REFRESH_INTERRUPTED",
        ].includes(errorCode(error))
      )
        await controller.fail(error);
    }
  }).catch(() => undefined);
}

// Register synchronously so Chrome can wake the worker for proxy authentication.
// Never inspect/store URLs, DNS queries, page contents or navigation history.
const attempts = new Map<string, number>();
chrome.webRequest.onAuthRequired.addListener(
  (details, respond) => {
    if (!respond) return undefined;
    void ready
      .then(() => {
        const proxy = controller.currentProxy();
        if (!proxyAuth(details, proxy)) {
          respond({});
          return;
        }
        const now = Date.now();
        for (const [id, when] of attempts)
          if (now - when > 60000) attempts.delete(id);
        if (
          !controller.state.wanted ||
          !proxy ||
          attempts.has(details.requestId) ||
          attempts.size >= 1024
        ) {
          respond({ cancel: true });
          return;
        }
        attempts.set(details.requestId, now);
        respond({
          authCredentials: {
            username: proxy.username,
            password: proxy.password,
          },
        });
      })
      .catch(() => respond({ cancel: true }));
    return undefined;
  },
  { urls: ["<all_urls>"] },
  ["asyncBlocking"],
);
// Track only in-flight challenges. Keeping completed requests for a minute
// exhausts the guard on busy pages and rejects unrelated valid proxy requests.
// Retain only request IDs, never destinations or request contents.
const forgetAttempt = (details: { requestId: string }) => {
  attempts.delete(details.requestId);
};
chrome.webRequest.onCompleted.addListener(forgetAttempt, {
  urls: ["<all_urls>"],
});
chrome.webRequest.onErrorOccurred.addListener(forgetAttempt, {
  urls: ["<all_urls>"],
});
let tickPending = false;
function scheduleTick() {
  if (tickPending) return;
  tickPending = true;
  void background(async () => {
    const generation = cancellationGeneration;
    await controller.tick();
    if (generation === cancellationGeneration && foregroundPending === 0)
      await controller.refreshAccount().catch(() => undefined);
    if (generation === cancellationGeneration && foregroundPending === 0)
      await controller.syncPreferences().catch(() => undefined);
  }).finally(() => {
    tickPending = false;
  });
}
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "connection") scheduleTick();
});
chrome.runtime.onStartup.addListener(() => {
  background(() => controller.tick());
});
chrome.runtime.onInstalled.addListener((details) => {
  background(() => controller.tick());
  if (details.reason === "install") {
    // Never fall back to a full browser tab when Chrome refuses the popup.
    void (async () => {
      try {
        await chrome.action.openPopup();
      } catch {
        // The normal toolbar popup remains available to open manually.
      }
    })();
  }
});
chrome.proxy.settings.onChange.addListener(() => {
  if (
    controller.state.phase === "CONNECTED" &&
    controller.state.lease?.configuration
  )
    background(() =>
      verifyProxy(controller.currentProxy()!, controller.routing()),
    );
});
let proxyCheckPending = false;
chrome.proxy.onProxyError.addListener(() => {
  if (!controller.state.wanted || proxyCheckPending) return;
  // A failed transaction is not proof that the entire connection is down.
  // Serialize with connect/disconnect and coalesce errors, including ones
  // generated by the probe itself. Do not inspect or retain event details.
  proxyCheckPending = true;
  void enqueue(async () => {
    try {
      await controller.checkProxy();
    } catch (error) {
      if (errorCode(error) !== "PROBE_INTERRUPTED")
        await controller.fail(error);
    }
  })
    .catch(() => undefined)
    .finally(() => {
      proxyCheckPending = false;
    });
});

let connectionCommand = 0;
chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.url !== chrome.runtime.getURL("popup.html")
  )
    return;
  const data = message as {
    type?: string;
    session?: string;
    revision?: number;
    target?: "LINK" | "PRIMARY";
    url?: string;
    email?: string;
    code?: string;
    country?: string;
    method?: string;
    methods?: unknown;
    enabled?: unknown;
    language?: string;
    action?: string;
    id?: string;
    subject?: string;
    description?: string;
    traffic?: TrafficSelection;
    submission?: SupportInput;
  };
  if (!data || typeof data.type !== "string") return;
  // Message I/O is independent of VPN work and never interrupts a probe.
  if (
    ["messages", "ackMessage", "openMessageLink", "targetMessage"].includes(
      data.type,
    )
  ) {
    void ready
      .then(async () => {
        if (typeof data.session !== "string") throw Error("INVALID_REQUEST");
        if (data.type === "messages")
          return controller.messages(data.session, languageCode(data.language));
        if (data.type === "targetMessage")
          return controller.targetMessage(
            data.session,
            data.id ?? "",
            data.revision ?? 0,
            data.target!,
          );
        if (data.type === "ackMessage")
          return controller.acknowledgeMessage(
            data.session,
            data.id ?? "",
            data.revision ?? 0,
          );
        if (
          controller.snapshot().messageSession !== data.session ||
          typeof data.url !== "string"
        )
          throw Error("INVALID_REQUEST");
        // Keep the popup alive so the successful open can unlock its Close button.
        await chrome.tabs.create({
          url: validateMessageUrl(data.url),
          active: false,
        });
        if (typeof data.id === "string" && typeof data.revision === "number") {
          await controller
            .targetMessage(data.session, data.id, data.revision, "LINK")
            .catch(() => {});
        }
        return { opened: true };
      })
      .then((value) => respond({ ok: true, value }))
      .catch((error) => respond({ ok: false, code: errorCode(error) }));
    return true;
  }
  // Opening the popup must not restart a connection proof. The connection
  // operation refreshes account data after verification itself.
  if (
    data.type === "refresh" &&
    controller.state.wanted &&
    ["CONNECTING", "VERIFYING"].includes(controller.state.phase)
  ) {
    void ready.then(() => respond({ ok: true, value: controller.snapshot() }));
    return true;
  }
  if (!["snapshot", "refresh", "checkComponent"].includes(data.type))
    controller.interruptAccountRefresh();
  if (
    data.type === "connect" &&
    !controller.state.wanted &&
    controller.state.phase === "DISCONNECTED" &&
    controller.state.session &&
    !controller.state.lease &&
    !controller.state.pending
  ) {
    // A fresh Connect has priority over a slow account refresh from popup open.
    // No lease allocation or cleanup is interrupted here.
    ++cancellationGeneration;
    controller.cancel();
  }
  if (data.type === "disconnect" || data.type === "logout") {
    ++cancellationGeneration;
    ++connectionCommand;
    controller.cancel();
    void ready
      .then(() => controller.disconnectLocally())
      .then(() =>
        enqueue(async () => {
          if (data.type === "logout") await controller.logout();
          return controller.snapshot();
        }),
      )
      .then((value) => {
        respond({ ok: true, value });
        scheduleTick();
      })
      .catch((error) => respond({ ok: false, code: errorCode(error) }));
    return true;
  }
  const foreground = ![
    "snapshot",
    "connect",
    "resetMethods",
    "checkComponent",
  ].includes(data.type);
  if (foreground) foregroundPending++;
  if (foreground) controller.interruptProbe();
  const text = (value: unknown, max: number) =>
    typeof value === "string" && value.length <= max ? value : "";
  const command = ["connect", "resetMethods"].includes(data.type)
    ? ++connectionCommand
    : connectionCommand;
  const task =
    data.type === "snapshot"
      ? ready.then(() => controller.snapshot())
      : enqueue(async () => {
          switch (data.type) {
            case "checkComponent":
              await controller.checkComponent();
              break;
            case "setAutomaticMethod":
              await controller.setAutomaticMethod(data.enabled);
              break;
            case "selectMethods":
              await controller.selectMethods(data.methods);
              background(() =>
                controller.refreshAccount().catch(() => undefined),
              );
              break;
            case "selectMethod":
              await controller.selectMethod(data.method);
              break;
            case "trafficCatalog":
              return controller.trafficCatalog();
            case "saveTraffic":
              if (!data.traffic) throw new Error("INVALID_REQUEST");
              await controller.saveTraffic(data.traffic);
              break;
            case "demo":
              await controller.demo();
              break;
            case "requestOtp":
              await controller.requestOtp(text(data.email, 254));
              break;
            case "resetOtp":
              await controller.resetOtp();
              break;
            case "login":
              await controller.login(text(data.email, 254), text(data.code, 6));
              break;
            case "refresh":
              if (foregroundPending === 1) await controller.refreshAccount();
              break;
            case "resetMethods":
            case "connect":
              background(async () => {
                if (command === connectionCommand) {
                  if (data.type === "resetMethods")
                    await controller.resetMethods(text(data.country, 4));
                  else await controller.connect(text(data.country, 4));
                  if (controller.state.wanted && foregroundPending === 0)
                    await controller.refreshAccount().catch(() => undefined);
                }
              });
              break;
            case "forgetLocalSession":
              await controller.forgetLocalSession();
              break;
            case "devices":
              return controller.devices();
            case "revokeDevice":
              return controller.revokeDevice(text(data.id, 36));
            case "billingPortal": {
              const initial = (
                await chrome.storage.local.get("billingInitialCountry")
              ).billingInitialCountry;
              await chrome.tabs.create({
                url: portalEntryURL(
                  await controller.billingPortal(
                    languageCode(data.language),
                    typeof initial === "string" && /^[A-Z]{2}$/.test(initial)
                      ? initial
                      : null,
                  ),
                  data.action === "cancel" ? "cancel" : "pay",
                ),
              });
              return { opened: true };
            }
            case "billing":
              return controller.billing();
            case "support":
              if (!data.submission) throw new Error("INVALID_REQUEST");
              return controller.support(data.submission);
            case "supportPending":
              return controller.supportPending();
            case "diagnostics":
              return controller.diagnostics(languageCode(data.language));
            default:
              throw new Error("INVALID_REQUEST");
          }
          return controller.snapshot();
        });
  void task
    .finally(() => {
      if (foreground) foregroundPending--;
      // Opening the popup can interrupt an egress probe for /me refresh.
      // Resume immediately once foreground work drains, not at the next alarm.
      if (
        foreground &&
        foregroundPending === 0 &&
        controller.state.wanted &&
        controller.state.phase === "VERIFYING"
      )
        scheduleTick();
    })
    .then((value) => respond({ ok: true, value }))
    .catch((error) => respond({ ok: false, code: errorCode(error) }));
  return true;
});
background(async () => {
  const generation = cancellationGeneration;
  await controller.tick();
  if (generation === cancellationGeneration && foregroundPending === 0)
    await controller.refreshAccount().catch(() => undefined);
});
