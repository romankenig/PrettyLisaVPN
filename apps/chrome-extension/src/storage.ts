import type { PrivateState } from "./controller";
import type { Session } from "./model";

interface Area {
  get(key: string): Promise<Record<string, unknown>>;
  set(value: Record<string, unknown>): Promise<void>;
}

// Auth, preferences and pending logout cleanup survive browser exit. Cleanup
// holds only auth, lease IDs and allocation journals, never native/private keys
// or proxy configurations; it cannot restore a signed-in UI. Active lease
// credentials and OTP forms remain in restricted session storage.
export function stateStorage(local: Area, session: Area) {
  return {
    async load(): Promise<Partial<PrivateState> | undefined> {
      const volatile = (await session.get("private")).private as
        PrivateState | undefined;
      const method = (await local.get("method"))
        .method as PrivateState["method"];
      const durable = await local.get("auth");
      const preferences = await local.get("automaticMethod");
      const cleanup = await local.get("cleanupSessions");
      const selection = await local.get("selectedMethods");
      const automatic = await local.get("automaticMethods");
      const successful = await local.get("lastSuccessfulMethod");
      const traffic = (await local.get("traffic"))
        .traffic as PrivateState["traffic"];
      // Upgrade a running 0.1.0 worker without forcing another OTP.
      const auth = ("auth" in durable ? durable.auth : volatile?.session) as
        Session | null | undefined;
      return volatile ||
        auth ||
        traffic ||
        method ||
        selection.selectedMethods ||
        successful.lastSuccessfulMethod ||
        cleanup.cleanupSessions
        ? {
            ...volatile,
            automaticMethod: preferences.automaticMethod !== false,
            cleanupSessions:
              cleanup.cleanupSessions as PrivateState["cleanupSessions"],
            selectedMethods: (selection.selectedMethods ??
              volatile?.selectedMethods) as PrivateState["selectedMethods"],
            automaticMethods:
              automatic.automaticMethods as PrivateState["automaticMethods"],
            lastSuccessfulMethod: ("lastSuccessfulMethod" in successful
              ? (successful.lastSuccessfulMethod ?? undefined)
              : volatile?.lastSuccessfulMethod) as PrivateState["lastSuccessfulMethod"],
            method: method ?? volatile?.method,
            traffic: traffic ?? volatile?.traffic,
            session: auth ?? undefined,
          }
        : undefined;
    },
    async save(value: PrivateState) {
      // Persist rotation/logout before publishing volatile state. A null marker
      // prevents a stale session record from resurrecting a signed-out account.
      await local.set({
        auth: value.session ?? null,
        cleanupSessions: value.cleanupSessions ?? [],
      });
      await local.set({ automaticMethod: value.automaticMethod !== false });
      await local.set({ automaticMethods: value.automaticMethods ?? null });
      if (value.method) await local.set({ method: value.method });
      if (value.selectedMethods)
        await local.set({ selectedMethods: value.selectedMethods });
      await local.set({
        lastSuccessfulMethod: value.lastSuccessfulMethod ?? null,
      });
      if (value.traffic) await local.set({ traffic: value.traffic });
      await session.set({ private: value });
    },
  };
}
