import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { revokeWithRetry } from "../api/revokeWithRetry";

afterEach(() => vi.useRealTimers());

it.each(["NETWORK_ERROR", "TIMEOUT", "SERVER_ERROR"] as const)(
  "recovers from %s, including a lost successful DELETE response",
  async (code) => {
    vi.useFakeTimers();
    const revoke = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(code))
      .mockResolvedValue({ status: "revoked" });
    const result = revokeWithRetry(revoke, new AbortController().signal);
    await vi.runAllTimersAsync();
    await result;
    expect(revoke).toHaveBeenCalledTimes(2);
  },
);

it("stops after three attempts and retains the failure", async () => {
  vi.useFakeTimers();
  const error = new ApiError("SERVER_ERROR");
  const revoke = vi.fn().mockRejectedValue(error);
  const result = revokeWithRetry(revoke, new AbortController().signal).catch(
    (e: unknown) => e,
  );
  await vi.runAllTimersAsync();
  expect(await result).toBe(error);
  expect(revoke).toHaveBeenCalledTimes(3);
});

it.each(["AUTH_INVALID", "DEVICE_NOT_FOUND", "INVALID_RESPONSE"] as const)(
  "does not retry %s",
  async (code) => {
    const error = new ApiError(code);
    const revoke = vi.fn().mockRejectedValue(error);
    await expect(
      revokeWithRetry(revoke, new AbortController().signal),
    ).rejects.toBe(error);
    expect(revoke).toHaveBeenCalledOnce();
  },
);

it("cancels retries when the screen or account changes", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const revoke = vi.fn().mockRejectedValue(new ApiError("TIMEOUT"));
  const result = revokeWithRetry(revoke, controller.signal).catch(
    (e: unknown) => e,
  );
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ name: "AbortError" });
  expect(revoke).toHaveBeenCalledOnce();
});
