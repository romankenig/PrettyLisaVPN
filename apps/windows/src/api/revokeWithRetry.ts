import { ApiError } from "./client";

/** DELETE /devices/{id} is idempotent, including a lost successful response. */
export async function revokeWithRetry(
  revoke: () => Promise<unknown>,
  signal: AbortSignal,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      await revoke();
      return;
    } catch (error) {
      if (
        signal.aborted ||
        attempt >= 2 ||
        !(error instanceof ApiError) ||
        !["NETWORK_ERROR", "TIMEOUT", "SERVER_ERROR"].includes(error.code)
      )
        throw error;
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(
          () => {
            signal.removeEventListener("abort", abort);
            resolve();
          },
          1000 * (attempt + 1),
        );
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    }
  }
}
