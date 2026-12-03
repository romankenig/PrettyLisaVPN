import { describe, expect, it, vi } from "vitest";
import {
  SupportClient,
  type PendingSupport,
  type SupportInput,
} from "./support";
import { collectDiagnostics, diagnosticEvent } from "./diagnostics";
import { Controller } from "./controller";
import fixture from "../fixtures/support-chrome-v3.json";

const owner = "11111111-1111-4111-8111-111111111111";
const input = (): SupportInput => ({
  request_id: owner,
  subject: "Connection",
  description: "Cannot connect",
  reply_email: "reply@example.com",
  images: [{ media: "image/png", data: "aGVsbG8=" }],
  includeDiagnostics: true,
  language: "en",
});
function setup() {
  let value: PendingSupport | undefined;
  const store = {
    load: async () => structuredClone(value),
    save: async (v: PendingSupport | undefined) => {
      value = structuredClone(v);
    },
  };
  const request = vi
    .fn<(path: string, options?: RequestInit) => Promise<unknown>>()
    .mockRejectedValue(new Error("SUPPORT_NOT_FOUND"));
  const client = new SupportClient(store, request);
  const diagnostics = () =>
    structuredClone(fixture) as ReturnType<typeof collectDiagnostics>;
  return { store, request, client, diagnostics };
}
describe("durable support submission", () => {
  it("automatically confirms a delivered report after losing its POST response", async () => {
    const { store, request, client, diagnostics } = setup();
    request
      .mockRejectedValueOnce(Error("SUPPORT_NOT_FOUND"))
      .mockRejectedValueOnce(Error("NETWORK_ERROR"))
      .mockResolvedValueOnce({ request_id: owner, status: "SENT" });
    await expect(client.submit(owner, input(), diagnostics)).resolves.toEqual({
      request_id: owner,
      status: "SENT",
    });
    expect(
      request.mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(1);
    expect(request.mock.calls[2][0]).toBe("/support/requests/" + owner);
    expect(await store.load()).toBeUndefined();
  });
  it("freezes report and bytes across worker restart and resolves a lost POST without sending twice", async () => {
    const { store, request, client, diagnostics } = setup();
    request
      .mockRejectedValueOnce(new Error("SUPPORT_NOT_FOUND"))
      .mockRejectedValueOnce(new Error("NETWORK_ERROR"));
    await expect(client.submit(owner, input(), diagnostics)).rejects.toThrow(
      "NETWORK_ERROR",
    );
    const frozen = await store.load();
    expect(frozen?.report.diagnostics).toEqual(fixture);
    expect(
      (request.mock.calls[1][1]?.body as FormData).getAll("screenshots"),
    ).toHaveLength(1);
    request.mockResolvedValueOnce({ request_id: owner, status: "ACCEPTED" });
    const restarted = new SupportClient(store, request);
    await restarted.submit(
      owner,
      { ...input(), subject: "edited", images: [] },
      () => {
        throw Error("must reuse frozen diagnostics");
      },
    );
    expect(
      request.mock.calls.filter(([, o]) => o?.method === "POST"),
    ).toHaveLength(1);
    expect(await store.load()).toBeUndefined();
  });
  it("replays the identical multipart payload after a definitely missing receipt", async () => {
    const { store, request, client, diagnostics } = setup();
    request
      .mockRejectedValueOnce(new Error("SUPPORT_NOT_FOUND"))
      .mockRejectedValueOnce(new Error("NETWORK_ERROR"));
    await client.submit(owner, input(), diagnostics).catch(() => {});
    request
      .mockRejectedValueOnce(new Error("SUPPORT_NOT_FOUND"))
      .mockResolvedValueOnce({ request_id: owner, status: "SENT" });
    await new SupportClient(store, request).submit(
      owner,
      { ...input(), subject: "changed" },
      diagnostics,
    );
    const bodies = request.mock.calls
      .filter(([, o]) => o?.method === "POST")
      .map(([, o]) => o!.body as FormData);
    expect(bodies[1].get("report")).toEqual(bodies[0].get("report"));
    expect(await (bodies[1].get("screenshots") as Blob).text()).toBe("hello");
  });
  it("keeps uncertain or malformed receipts pending, but clears definitive initial rejections", async () => {
    for (const code of [
      "INVALID_REQUEST",
      "ATTACHMENT_REJECTED",
      "RATE_LIMITED",
      "NETWORK_ERROR",
      "INVALID_RESPONSE",
    ]) {
      const { store, request, client, diagnostics } = setup();
      request
        .mockRejectedValueOnce(new Error("SUPPORT_NOT_FOUND"))
        .mockRejectedValueOnce(new Error(code));
      await expect(client.submit(owner, input(), diagnostics)).rejects.toThrow(
        code,
      );
      expect(Boolean(await store.load())).toBe(
        ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(code),
      );
    }
    const { store, request, client, diagnostics } = setup();
    request.mockResolvedValueOnce({ request_id: owner, status: "invented" });
    await expect(client.submit(owner, input(), diagnostics)).rejects.toThrow(
      "INVALID_RESPONSE",
    );
    expect(await store.load()).toBeDefined();
    expect(request).toHaveBeenCalledOnce();
  });
  it("isolates accounts and omits diagnostics when unchecked", async () => {
    const { store, request, client, diagnostics } = setup();
    request.mockRejectedValue(new Error("NETWORK_ERROR"));
    await client
      .submit(owner, { ...input(), includeDiagnostics: false }, () => {
        throw Error("opted out");
      })
      .catch(() => {});
    expect((await store.load())?.report.diagnostics).toBeNull();
    expect(await client.pending("other-account")).toBeUndefined();
    expect(await store.load()).toBeUndefined();
    await client.submit(owner, input(), diagnostics).catch(() => {});
    expect(await store.load()).toBeDefined();
  });
  it("rejects count, individual/total size, invalid base64 and unsupported media before storage or network", async () => {
    const image = {
      media: "image/png",
      data: btoa("x".repeat(4 * 1024 * 1024)),
    };
    for (const images of [
      Array(4).fill(input().images[0]),
      [{ media: "text/html", data: "aA==" }],
      [{ media: "image/png", data: "!" }],
      [{ media: "image/png", data: btoa("x".repeat(5 * 1024 * 1024 + 1)) }],
      Array(3).fill(image),
    ]) {
      const { store, request, client, diagnostics } = setup();
      await expect(
        client.submit(owner, { ...input(), images }, diagnostics),
      ).rejects.toThrow();
      expect(await store.load()).toBeUndefined();
      expect(request).not.toHaveBeenCalled();
    }
  });
});
it("exports only bounded diagnostic fields and fixed codes, never auth/proxy/browsing data", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(fixture.collected_at));
    const state = {
      ...new Controller({} as never).state,
      backend: "1.3.0",
      phase: "FAILED" as const,
      error: "https://private.example/?token=secret",
      session: {
        session_id: owner,
        access_token: "SECRET_ACCESS",
        refresh_token: "SECRET_REFRESH",
      },
    };
    const event = diagnosticEvent(state);
    expect(event.code).toBe("REQUEST_FAILED");
    const result = collectDiagnostics(
      { ...state, diagnostics: Array(150).fill(event) },
      "0.9.0",
      "en",
    );
    expect(result.events).toHaveLength(100);
    expect(JSON.stringify(result)).not.toMatch(/SECRET|private.example|token=/);
    state.error = "NETWORK_ERROR";
    expect(
      collectDiagnostics(
        { ...state, diagnostics: [diagnosticEvent(state)] },
        "0.9.0",
        "en",
      ),
    ).toEqual(fixture);
  } finally {
    vi.useRealTimers();
  }
});
