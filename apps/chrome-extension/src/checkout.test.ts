import { expect, it, vi } from "vitest";
import { rememberInitialCountry } from "./checkout";

it("does not observe an exit location while the proxy is active", async () => {
  const request = vi.fn();
  const storage = { get: vi.fn(), set: vi.fn() };
  await rememberInitialCountry(storage, request, () => false);
  expect(request).not.toHaveBeenCalled();
  expect(storage.set).not.toHaveBeenCalled();
});

it("retains the first country without sending credentials", async () => {
  const value: Record<string, unknown> = {};
  const storage = {
    get: async () => value,
    set: async (next: Record<string, unknown>) => {
      Object.assign(value, next);
    },
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(JSON.stringify({ success: true, country_code: "RU" })),
    );
  await rememberInitialCountry(storage, request, () => true);
  await rememberInitialCountry(storage, request, () => true);
  expect(value.billingInitialCountry).toBe("RU");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1]?.credentials).toBe("omit");
});

it("discards an observation when connection starts during the lookup", async () => {
  let disconnected = true;
  const storage = { get: async () => ({}), set: vi.fn() };
  const request = vi.fn<typeof fetch>().mockImplementation(async () => {
    disconnected = false;
    return new Response(JSON.stringify({ success: true, country_code: "RU" }));
  });
  await rememberInitialCountry(storage, request, () => disconnected);
  expect(storage.set).not.toHaveBeenCalled();
});
