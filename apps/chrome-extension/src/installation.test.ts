import { describe, expect, it, vi } from "vitest";
import { installationIdentity } from "./installation";
import type { NativePort } from "./native";

const canonical = "11111111-1111-4111-8111-111111111111";
const legacy = "22222222-2222-4222-8222-222222222222";
function fixture(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  const storage = {
    get: vi.fn(async (key: string) => ({ [key]: data[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => {
      Object.assign(data, values);
    }),
  };
  const native = {
    available: vi.fn(async () => false),
    identity: vi.fn(async () => canonical),
  };
  return { data, storage, native: native as typeof native & NativePort };
}

describe("durable Chrome installation identity", () => {
  it("uses the same ID in independent unpacked and Store profiles on Windows", async () => {
    for (const initial of [{}, { installation: legacy }]) {
      const f = fixture(initial);
      expect(await installationIdentity(f.storage, f.native, true)()).toBe(
        canonical,
      );
      expect(f.native.available).not.toHaveBeenCalled();
      expect(f.data).toEqual({ installation: canonical, nativeIdentity: true });
    }
  });
  it("retries a failed host startup instead of registering a temporary ID", async () => {
    const f = fixture();
    f.native.identity.mockRejectedValueOnce(Error("NATIVE_UNAVAILABLE"));
    expect(await installationIdentity(f.storage, f.native, true)()).toBe(
      canonical,
    );
    expect(f.native.identity).toHaveBeenCalledTimes(2);
    expect(f.native.identity.mock.calls[0]).toEqual(
      f.native.identity.mock.calls[1],
    );
  });
  it.each([
    {},
    { installation: legacy },
    { installation: canonical, nativeIdentity: true },
  ])(
    "does not create or replace an identity when the Windows component is unavailable: %j",
    async (initial) => {
      const f = fixture(initial);
      f.native.identity.mockRejectedValue(Error("NATIVE_UNAVAILABLE"));
      const resolve = installationIdentity(f.storage, f.native, true);
      await expect(resolve()).rejects.toThrow("NATIVE_IDENTITY_UNAVAILABLE");
      expect(f.storage.set).not.toHaveBeenCalled();
      expect(f.data).toEqual(initial);
      f.native.identity.mockResolvedValue(canonical);
      expect(await resolve()).toBe(canonical);
    },
  );
  it("coalesces simultaneous registration requests", async () => {
    const f = fixture();
    const resolve = installationIdentity(f.storage, f.native, true);
    expect(await Promise.all([resolve(), resolve(), resolve()])).toEqual([
      canonical,
      canonical,
      canonical,
    ]);
    expect(f.native.identity).toHaveBeenCalledOnce();
  });
  it("preserves browser-only identity on platforms without the Windows bridge", async () => {
    const f = fixture({ installation: legacy });
    expect(await installationIdentity(f.storage, f.native, false)()).toBe(
      legacy,
    );
    expect(f.native.identity).not.toHaveBeenCalled();
  });
  it("never falls back after a bridge identity was established", async () => {
    const f = fixture({ installation: canonical, nativeIdentity: true });
    f.native.identity.mockRejectedValue(Error("NATIVE_UNAVAILABLE"));
    await expect(
      installationIdentity(f.storage, f.native, false)(),
    ).rejects.toThrow("NATIVE_IDENTITY_UNAVAILABLE");
    expect(f.storage.set).not.toHaveBeenCalled();
  });
});
