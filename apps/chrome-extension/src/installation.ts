import { UUID } from "./model";
import type { NativePort } from "./native";

interface IdentityStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(value: Record<string, unknown>): Promise<void>;
}

// Windows installations share the bridge's durable ID across Chrome profiles,
// unpacked folders and the Store extension. A slow/missing host must never
// register a temporary device that changes on the next successful host startup.
export function installationIdentity(
  storage: IdentityStorage,
  native: NativePort,
  windows: boolean,
) {
  let pending: Promise<string> | undefined;
  async function resolve() {
    const stored = (await storage.get("installation")).installation;
    const seed =
      typeof stored === "string" && UUID.test(stored)
        ? stored
        : crypto.randomUUID();
    const known = (await storage.get("nativeIdentity")).nativeIdentity === true;
    if (windows || known || (await native.available())) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const installation = await native.identity(seed);
          if (!UUID.test(installation))
            throw Error("NATIVE_IDENTITY_UNAVAILABLE");
          await storage.set({ installation, nativeIdentity: true });
          return installation;
        } catch {
          if (attempt === 1) throw Error("NATIVE_IDENTITY_UNAVAILABLE");
        }
      }
    }
    await storage.set({ installation: seed, nativeIdentity: false });
    return seed;
  }
  return () => {
    pending ??= resolve().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
