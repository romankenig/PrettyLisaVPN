/** Fixed control-plane destinations. Persisted state can select, never add, an origin. */
export const apiOrigins = (canonical: string): readonly string[] => {
  if (canonical === "https://api.prettylisavpn.com")
    return [
      "https://api-a.prettylisavpn.com",
      "https://api-b.prettylisavpn.com",
      canonical,
    ];
  if (canonical === "https://api.test.prettylisavpn.com") return [canonical];
  return [];
};

export interface OriginStore {
  read(): Promise<string | null>;
  write(origin: string): Promise<void>;
}
type Transport = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only contracts with an existing durable server-side deduplication barrier may replay. */
export function replayable(path: string, init: RequestInit): boolean {
  const method = (init.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") return true;
  if (method !== "POST" || typeof init.body !== "string") return false;
  if (/^\/vpn\/(?:wireguard\/)?sessions$/.test(path)) {
    return uuid.test(new Headers(init.headers).get("Idempotency-Key") ?? "");
  }
  try {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    if (path === "/auth/refresh")
      return uuid.test(String(body.rotation_id ?? ""));
    if (path === "/billing/operations" || path === "/support/requests") {
      return uuid.test(String(body.request_id ?? ""));
    }
  } catch {
    /* An unknown body is never permission to replay. */
  }
  return false;
}

export function createApiFailover(
  send: Transport,
  canonical: string,
  store: OriginStore,
  now: () => number = Date.now,
): Transport {
  const allowed = apiOrigins(canonical);
  if (allowed.length < 2) return send;
  let selected = allowed[0];
  let readyUntil = 0;
  const failures = new Map<string, { count: number; until: number }>();
  const loaded = store
    .read()
    .then((value) => {
      if (value && allowed.includes(value)) selected = value;
    })
    .catch(() => undefined);
  let choosing: Promise<void> | undefined;
  const failed = (origin: string) => {
    const count = Math.min(5, (failures.get(origin)?.count ?? 0) + 1);
    failures.set(origin, {
      count,
      until: now() + Math.min(300000, 15000 * 2 ** (count - 1)),
    });
    if (selected === origin) readyUntil = 0;
  };
  const candidates = () =>
    [selected, ...allowed.filter((origin) => origin !== selected)].filter(
      (origin) => (failures.get(origin)?.until ?? 0) <= now(),
    );
  const accepted = async (origin: string) => {
    failures.delete(origin);
    selected = origin;
    readyUntil = now() + 30000;
    try {
      await store.write(origin);
    } catch {
      /* Storage failure must not lose authorization. */
    }
  };
  const timed = async (url: string, init: RequestInit, timeout: number) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (init.signal?.aborted) controller.abort();
    else init.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try {
      const response = await send(url, {
        ...init,
        redirect: "error",
        credentials: "omit",
        signal: controller.signal,
      });
      // Keep cancellation/deadline attached through the body, not just headers.
      const body = await response.arrayBuffer();
      if (body.byteLength > 16 * 1024 * 1024)
        throw new Error("API_RESPONSE_TOO_LARGE");
      return new Response(
        response.status === 204 ||
          response.status === 304 ||
          init.method === "HEAD"
          ? null
          : body,
        {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        },
      );
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", abort);
    }
  };
  const choose = async () => {
    if (now() < readyUntil) return;
    for (const origin of candidates()) {
      try {
        const response = await timed(
          origin + "/ready",
          { cache: "no-store" },
          2000,
        );
        if ([401, 403, 429].includes(response.status))
          throw new Error("API_ENTRY_REJECTED");
        const body = await response.json();
        if (
          response.ok &&
          body.status === "ready" &&
          body.dependencies?.postgresql === true &&
          body.dependencies?.valkey === true
        ) {
          await accepted(origin);
          return;
        }
        // Authentication/rate limits are definitive, including on readiness.
        if ([401, 403, 429].includes(response.status))
          throw new Error("API_ENTRY_REJECTED");
      } catch (error) {
        if (error instanceof Error && error.message === "API_ENTRY_REJECTED")
          throw error;
      }
      failed(origin);
    }
    throw new Error("API_UNAVAILABLE");
  };
  return async (input, init = {}) => {
    // Request streams cannot safely be replayed. Existing callers pass URL + immutable body.
    if (typeof input !== "string" && !(input instanceof URL))
      return send(input, init);
    const url = new URL(String(input));
    if (url.origin !== canonical) return send(input, init);
    await loaded;
    if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const canReplay = replayable(url.pathname, init);
    if (!canReplay) {
      choosing ??= choose().finally(() => {
        choosing = undefined;
      });
      await choosing;
    }
    const origins = canReplay ? candidates() : [selected];
    let lastResponse: Response | undefined;
    let lastError: unknown = new Error("API_UNAVAILABLE");
    for (const origin of origins) {
      if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        const response = await timed(
          origin + url.pathname + url.search,
          init,
          12000,
        );
        if (![502, 503, 504].includes(response.status)) {
          if (response.ok) await accepted(origin);
          return response;
        }
        // Business errors must not be bypassed by visiting another entry.
        const body: unknown = await response
          .clone()
          .json()
          .catch(() => null);
        if (body && typeof body === "object" && "error" in body)
          return response;
        lastResponse = response;
      } catch (error) {
        if (init.signal?.aborted) throw error;
        lastError = error;
      }
      failed(origin);
      if (!canReplay) break;
    }
    if (lastResponse) return lastResponse;
    throw lastError;
  };
}
