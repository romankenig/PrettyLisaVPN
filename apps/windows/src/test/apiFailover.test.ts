import { describe, expect, it } from "vitest";
import {
  apiOrigins,
  createApiFailover,
  replayable,
} from "../../../../packages/client-routing/apiFailover";

const canonical = "https://api.prettylisavpn.com";
const [a, b] = apiOrigins(canonical);
const id = "718c0460-6418-4e51-9566-dca8f6cc4bbc";
const ready = () =>
  Response.json({
    status: "ready",
    dependencies: { postgresql: true, valkey: true },
  });
describe("fixed API entry failover", () => {
  it("does not bind the caller as the native fetch receiver in isolated builds", async () => {
    const receivers: unknown[] = [];
    const send = async function (this: unknown) {
      receivers.push(this);
      return ready();
    };
    const client = {
      fetch: createApiFailover(send, "https://api.test.prettylisavpn.com", {
        read: async () => null,
        write: async () => {},
      }),
    };
    await client.fetch("https://api.test.prettylisavpn.com/health");
    expect(receivers).toEqual([undefined]);
  });
  it.each([401, 403, 429])(
    "stops readiness selection on an empty HTTP %s",
    async (status) => {
      const urls: string[] = [];
      const send = createApiFailover(
        async (input) => {
          urls.push(String(input));
          return new Response(null, { status });
        },
        canonical,
        { read: async () => null, write: async () => {} },
      );
      await expect(
        send(canonical + "/auth/request-otp", { method: "POST", body: "{}" }),
      ).rejects.toThrow("API_ENTRY_REJECTED");
      expect(urls).toEqual([a + "/ready"]);
    },
  );
  it("keeps test isolated and rejects injected persisted origins", async () => {
    expect(apiOrigins("https://api.test.prettylisavpn.com")).toHaveLength(1);
    const urls: string[] = [];
    const transport = createApiFailover(
      async (input) => {
        urls.push(String(input));
        return ready();
      },
      canonical,
      { read: async () => "https://evil.example", write: async () => {} },
    );
    await transport(canonical + "/me", {
      headers: { Authorization: "Bearer token" },
    });
    expect(urls).toEqual([a + "/me"]);
  });
  it("retains B without preferred failback and cools down failed A", async () => {
    const urls: string[] = [],
      saved: string[] = [];
    const transport = createApiFailover(
      async (input) => {
        urls.push(String(input));
        if (String(input).startsWith(a)) throw Error("offline");
        return ready();
      },
      canonical,
      {
        read: async () => null,
        write: async (value) => {
          saved.push(value);
        },
      },
    );
    await transport(canonical + "/version");
    await transport(canonical + "/me");
    expect(urls).toEqual([a + "/version", b + "/version", b + "/me"]);
    expect(saved).toEqual([b, b]);
  });
  it.each([401, 403, 429, 422, 500])(
    "does not route around HTTP %s",
    async (status) => {
      let calls = 0;
      const transport = createApiFailover(
        async () => {
          calls++;
          return Response.json(
            { error: { code: "BUSINESS_ERROR" } },
            { status },
          );
        },
        canonical,
        { read: async () => null, write: async () => {} },
      );
      expect((await transport(canonical + "/me")).status).toBe(status);
      expect(calls).toBe(1);
    },
  );
  it("does not replay a possibly delivered OTP", async () => {
    const writes: string[] = [];
    const transport = createApiFailover(
      async (input, init) => {
        if (String(input).endsWith("/ready")) return ready();
        writes.push(String(input));
        expect(init?.body).toBe('{"email":"test@example.org"}');
        throw Error("lost response");
      },
      canonical,
      { read: async () => null, write: async () => {} },
    );
    await expect(
      transport(canonical + "/auth/request-otp", {
        method: "POST",
        body: '{"email":"test@example.org"}',
      }),
    ).rejects.toThrow();
    expect(writes).toEqual([a + "/auth/request-otp"]);
  });
  it("replays a durable operation sequentially with the same body and key", async () => {
    const writes: RequestInit[] = [];
    let inFlight = false;
    const transport = createApiFailover(
      async (input, init) => {
        expect(inFlight).toBe(false);
        inFlight = true;
        writes.push(init!);
        await Promise.resolve();
        inFlight = false;
        if (String(input).startsWith(a)) throw Error("lost response");
        return Response.json({ status: "PENDING" });
      },
      canonical,
      { read: async () => null, write: async () => {} },
    );
    const body = JSON.stringify({ request_id: id });
    await transport(canonical + "/billing/operations", {
      method: "POST",
      body,
    });
    expect(writes.map((r) => r.body)).toEqual([body, body]);
  });
  it("does not replay unrecognized mutations or legacy refresh", () => {
    expect(replayable("/auth/refresh", { method: "POST", body: "{}" })).toBe(
      false,
    );
    expect(
      replayable("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ rotation_id: id }),
      }),
    ).toBe(true);
    expect(
      replayable("/anything", {
        method: "POST",
        body: JSON.stringify({ request_id: id }),
      }),
    ).toBe(false);
  });
  it("does not convert caller cancellation to failover", async () => {
    const abort = new AbortController();
    let calls = 0;
    const transport = createApiFailover(
      async () => {
        calls++;
        abort.abort();
        throw Error("aborted");
      },
      canonical,
      { read: async () => null, write: async () => {} },
    );
    await expect(
      transport(canonical + "/me", { signal: abort.signal }),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
