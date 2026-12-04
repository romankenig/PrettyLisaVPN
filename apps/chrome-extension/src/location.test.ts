import { describe, expect, it, vi } from "vitest";
import { locate, validIP } from "./location";

describe("route-specific public metadata", () => {
  it("uses the Android secondary provider when the primary is unavailable", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(Error("offline"))
      .mockResolvedValueOnce(
        Response.json({ ip: "192.0.2.1", country: "RU", city: "Moscow" }),
      );
    expect(await locate(request, new AbortController().signal)).toEqual({
      ip: "192.0.2.1",
      country: "RU",
      city: "Moscow",
    });
    expect(request.mock.calls[1][0]).toBe("https://ipinfo.io/json");
    for (const [, options] of request.mock.calls) {
      expect(options?.credentials).toBe("omit");
      expect(options?.headers).toBeUndefined();
      expect(options?.redirect).toBe("error");
    }
  });
  it("retains the proven VPN IP without inventing a location when metadata fails or disagrees", async () => {
    for (const result of [
      { success: false },
      { success: true, ip: "192.0.2.2", country_code: "RU" },
    ]) {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(result));
      expect(
        await locate(request, new AbortController().signal, "192.0.2.1"),
      ).toEqual({ ip: "192.0.2.1", country: null, city: null });
      expect(request).toHaveBeenCalledTimes(1);
    }
  });
  it("discards results when the route changes while the lookup is in flight", async () => {
    const abort = new AbortController();
    const request = vi.fn<typeof fetch>(async () => {
      abort.abort();
      return Response.json({
        success: true,
        ip: "192.0.2.1",
        country_code: "DE",
      });
    });
    expect(await locate(request, abort.signal)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("bounds an unavailable provider and returns unknown without affecting VPN state", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ success: true, ip: "999.1.1.1" }));
    expect(await locate(request, new AbortController().signal)).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
    expect(validIP("::1")).toBe(true);
    expect(validIP("::::")).toBe(false);
    expect(validIP("example.com")).toBe(false);
  });
});
