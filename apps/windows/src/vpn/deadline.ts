/** One wall-clock budget, including token refresh, retries and slow transports. */
export async function vpnDeadline<T>(
  milliseconds: number,
  parent: AbortSignal,
  code: string,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  parent.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(parent.reason);
  parent.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () => controller.abort(new Error(code)),
    milliseconds,
  );
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([operation(controller.signal), aborted]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
    controller.signal.removeEventListener("abort", onAbort);
  }
}
