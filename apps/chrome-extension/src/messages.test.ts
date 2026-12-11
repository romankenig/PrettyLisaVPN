import { describe, expect, it, vi } from "vitest";
import {
  parseMessages,
  validateMessageUrl,
  validateAcknowledgement,
} from "./messages";
import { createMessagesClient } from "./messages-client";
import { Controller, type Ports } from "./controller";
const id = "11111111-1111-4111-8111-111111111111";
const raw = () => ({
  id,
  revision: 1,
  title: "PrettyLisaVPN",
  kind: "announcement",
  fallback_text: "fallback",
  blocks: [{ type: "paragraph", text: "hello" }],
  dismissal_mode: "ONCE",
  links: [],
  dismiss_label: "Close",
  expires_at: null,
});
const envelope = (message = raw()) => ({
  schema_version: 2,
  messages: [message],
});
const context = {
  platform: "CHROME_EXTENSION" as const,
  app_version: "1.3.0",
  locale: "de",
  schema_version: 2 as const,
};
describe("message contract", () => {
  it("reports target actions independently of closure receipts without URLs", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id, revision: 1, acted: true })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id, revision: 1, acknowledged: true })),
      );
    const client = createMessagesClient(
      "https://api.example.invalid",
      transport,
    );
    await client.act!(
      "token",
      { id, revision: 1 },
      "LINK",
      new AbortController().signal,
    );
    expect(JSON.parse(transport.mock.calls[0][1]!.body as string)).toEqual({
      revision: 1,
      kind: "LINK",
    });
    expect(transport.mock.calls[0][0]).toBe(
      `https://api.example.invalid/messages/${id}/actions`,
    );
    await expect(
      client.act!(
        "token",
        { id, revision: 1 },
        "PRIMARY",
        new AbortController().signal,
      ),
    ).rejects.toThrow("INVALID_RESPONSE");
  });
  it("parses all modes and legacy; handles unknown content safely", () => {
    for (const mode of ["ONCE", "NEXT_VISIT", "REQUIRE_LINK"]) {
      const row = {
        ...raw(),
        dismissal_mode: mode,
        links: [{ label: "Site", url: "https://prettylisavpn.com" }],
      };
      expect(
        parseMessages({ schema_version: 2, messages: [row] })[0].dismissal_mode,
      ).toBe(mode);
    }
    expect(
      parseMessages({ schema_version: 1, messages: [raw()] })[0].dismissal_mode,
    ).toBe("LEGACY");
    const row = {
      ...raw(),
      blocks: [{ type: "future", text: "unsafe" }],
      primary_action: { type: "FUTURE" },
    };
    expect(parseMessages(envelope(row))[0]).toMatchObject({
      blocks: [{ type: "paragraph", text: "fallback" }],
      primary_action: null,
    });
  });
  it("rejects unsafe URLs, duplicates, unknown modes and required-without-links", () => {
    for (const url of [
      "http://example.com",
      "javascript:alert(1)",
      "https://user:pass@example.com",
      "https://example.com:444",
      "https://example.com\\evil",
      "https://example.com/\n",
      "https://@example.com",
    ])
      expect(() => validateMessageUrl(url)).toThrow();
    expect(() =>
      parseMessages({ schema_version: 2, messages: [raw(), raw()] }),
    ).toThrow();
    for (const mode of ["REQUIRE_LINK", "bad"])
      expect(() =>
        parseMessages(envelope({ ...raw(), dismissal_mode: mode })),
      ).toThrow();
    expect(() => parseMessages(envelope({ ...raw(), blocks: [] }))).toThrow();
    expect(() =>
      validateAcknowledgement(
        { id, revision: 2, acknowledged: true },
        parseMessages(envelope())[0],
      ),
    ).toThrow();
  });
  it("falls back only on 422 and uses authenticated no-store requests and exact ACK", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({}, { status: 422 }))
      .mockResolvedValueOnce(
        Response.json({ schema_version: 1, messages: [raw()] }),
      )
      .mockResolvedValueOnce(
        Response.json({ id, revision: 1, acknowledged: true }),
      );
    const client = createMessagesClient("https://example.com", transport);
    const messages = await client.list(
      "token",
      context,
      new AbortController().signal,
    );
    expect(String(transport.mock.calls[0][0])).toContain(
      "platform=CHROME_EXTENSION",
    );
    expect(String(transport.mock.calls[1][0])).toContain("schema_version=1");
    expect(transport.mock.calls[0][1]).toMatchObject({
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    await client.acknowledge(
      "token",
      messages[0],
      new AbortController().signal,
    );
    expect(JSON.parse(String(transport.mock.calls[2][1]?.body))).toEqual({
      revision: 1,
    });
  });
  it("enforces byte limits, timeouts, response validation and auth errors", async () => {
    for (const response of [
      Response.json({}, { status: 401 }),
      Response.json({}, { status: 503 }),
      Response.json({ ...envelope(), extra: "中".repeat(22000) }),
      Response.json({ invalid: true }),
    ]) {
      await expect(
        createMessagesClient("https://example.com", async () => response).list(
          "token",
          context,
          new AbortController().signal,
        ),
      ).rejects.toThrow();
    }
    const stalled: typeof fetch = async (_url, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () => reject(Error("abort"))),
      );
    await expect(
      createMessagesClient("https://example.com", stalled, 5).list(
        "token",
        context,
        new AbortController().signal,
      ),
    ).rejects.toThrow("UNAVAILABLE");
  });
});
it("isolates sessions and skips DEMO/pending accounts without affecting VPN on message failure", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(envelope()));
  const io = { appVersion: "1.3.0", fetch: fetcher } as unknown as Ports;
  const controller = new Controller(io);
  controller.state.session = {
    session_id: id,
    access_token: "token",
    refresh_token: "refresh",
  };
  controller.state.account = {
    id,
    email: "fixture@example.com",
    plan: "FREE",
    active_device_count: 1,
  };
  expect(await controller.messages(id, "fr")).toHaveLength(1);
  await expect(controller.messages("different", "fr")).rejects.toThrow();
  controller.state.account.plan = "DEMO";
  await expect(controller.messages(id, "fr")).rejects.toThrow();
  controller.state.account.plan = "FREE";
  controller.state.account.device_limit_reached = true;
  await expect(controller.messages(id, "fr")).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  controller.state.account.device_limit_reached = false;
  controller.state.phase = "CONNECTED";
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  await expect(controller.messages(id, "fr")).rejects.toThrow("AUTH_INVALID");
  expect(controller.state.phase).toBe("CONNECTED");
  expect(controller.state.session).toBeDefined();
  let finish!: (value: Response) => void;
  fetcher.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const stale = controller.messages(id, "fr");
  delete controller.state.session;
  finish(Response.json(envelope()));
  await expect(stale).rejects.toThrow();
});
