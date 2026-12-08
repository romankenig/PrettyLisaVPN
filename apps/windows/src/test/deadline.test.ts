import { afterEach, expect, it, vi } from "vitest";
import { vpnDeadline } from "../vpn/deadline";
afterEach(() => vi.useRealTimers());
it("includes a stalled token/transport in the shared deadline", async () => {
  vi.useFakeTimers();
  let signal!: AbortSignal;
  const result = vpnDeadline(
    8000,
    new AbortController().signal,
    "VPN_VERIFICATION_FAILED",
    async (value) => {
      signal = value;
      return new Promise(() => {});
    },
  ).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(8000);
  expect(await result).toMatchObject({ message: "VPN_VERIFICATION_FAILED" });
  expect(signal.aborted).toBe(true);
});
it("cancels immediately and removes the timer after cancellation or success", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const result = vpnDeadline(
    8000,
    controller.signal,
    "TIMEOUT",
    async () => new Promise(() => {}),
  ).catch((error: unknown) => error);
  controller.abort();
  expect(await result).toMatchObject({ name: "AbortError" });
  expect(vi.getTimerCount()).toBe(0);
  expect(
    await vpnDeadline(
      8000,
      new AbortController().signal,
      "TIMEOUT",
      async () => true,
    ),
  ).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
