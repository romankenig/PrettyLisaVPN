import {
  report,
  resolveRemote,
} from "../../../../packages/client-routing/remote";
import { describe, expect, it } from "vitest";
import {
  createTrafficSelection,
  emptyTraffic,
  normalizeMask,
  parseTrafficCatalog,
  routingPolicy,
  refreshServices,
  normalizeServiceNetwork,
  seedTrafficDefaults,
  selectionAnalytics,
} from "../vpn/traffic";

describe("device traffic rules", () => {
  it("enables automatic routing on upgrade and preserves opt-out including DEMO", () => {
    const legacy = {
      mode: "include" as const,
      include: { services: [], masks: ["example.com"] },
      exclude: { services: [], masks: [] },
    };
    let saved = JSON.stringify(legacy);
    const storage = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
    };
    const store = createTrafficSelection(storage);
    expect(routingPolicy(store.current()).automatic_route).toBe(true);
    store.save({ ...store.current(), automatic_route: false });
    expect(
      routingPolicy(createTrafficSelection(storage).current(), true),
    ).toEqual({ mode: "all", domains: [], automatic_route: false });
    expect(routingPolicy(emptyTraffic()).automatic_route).toBe(true);
  });
  it("seeds new devices once from the catalog and preserves old or intentionally empty lists", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    const store = createTrafficSelection(storage);
    const catalog = [
      "youtube",
      "telegram",
      "vk",
      "gosuslugi",
      "dzen",
      "ok",
      "mail",
      "yandex",
      "max",
      "ozon",
      "rutube",
      "wildberries",
    ].map((slug, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      slug,
      name: slug,
      icon: slug,
      domains: [`${slug}.example.com`],
    }));
    expect(store.current().preset_defaults).toBe(true);
    expect(seedTrafficDefaults(store.current(), catalog.slice(0, 2))).toBe(
      store.current(),
    );
    const seeded = seedTrafficDefaults(
      { ...store.current(), mode: "include" },
      catalog,
    );
    expect(seeded.include.services.map((v) => v.slug)).toEqual([
      "youtube",
      "telegram",
    ]);
    expect(seeded.exclude.services.map((v) => v.slug)).toEqual([
      "vk",
      "gosuslugi",
      "dzen",
      "ok",
      "mail",
      "yandex",
      "max",
      "ozon",
      "rutube",
      "wildberries",
    ]);
    store.save(seeded);
    expect(createTrafficSelection(storage).current()).toEqual(seeded);
    const cleared = { ...seeded, include: emptyTraffic().include };
    store.save(cleared);
    expect(
      seedTrafficDefaults(createTrafficSelection(storage).current(), catalog),
    ).toEqual(cleared);
    store.save(emptyTraffic());
    expect(
      seedTrafficDefaults(createTrafficSelection(storage).current(), catalog),
    ).toEqual(emptyTraffic());
  });
  it("accepts large preset selections plus manual masks within the engine bound", () => {
    const services = Array.from({ length: 12 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      slug: `service-${i}`,
      name: `Service ${i}`,
      icon: "generic",
      domains: Array.from({ length: 64 }, (_, j) => `s${i}-${j}.example.com`),
    }));
    const masks = Array.from({ length: 256 }, (_, i) => `m${i}.example.com`);
    const value = {
      ...emptyTraffic(),
      mode: "include" as const,
      include: { services, masks },
      exclude: { services, masks },
    };
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, raw: string) => {
        memory.set(key, raw);
      },
    };
    createTrafficSelection(storage).save(value);
    const restored = createTrafficSelection(storage).current();
    for (const mode of ["include", "exclude"] as const) {
      expect(routingPolicy({ ...restored, mode }).domains).toHaveLength(1024);
    }
    expect(() =>
      routingPolicy({
        ...value,
        include: { services, masks: [...masks, "extra.com"] },
      }),
    ).toThrow();
    expect(() =>
      routingPolicy({
        ...value,
        include: {
          masks,
          services: [
            ...services,
            {
              ...services[0],
              id: "00000000-0000-4000-8000-999999999999",
              domains: ["extra.com"],
            },
          ],
        },
      }),
    ).toThrow();
  });
  it("keeps service IP networks separate from manual domains and inverse lists", () => {
    const service = {
      id: "6cbb9213-108e-5bf7-b4f9-5f10a42d2b0c",
      slug: "telegram",
      name: "Telegram",
      icon: "telegram",
      domains: ["telegram.org"],
      ipv4_cidrs: ["91.108.4.0/22"],
    };
    const value = {
      ...emptyTraffic(),
      mode: "include" as const,
      include: { services: [service], masks: ["example.com"] },
    };
    expect(routingPolicy(value)).toEqual({
      mode: "include",
      automatic_route: true,
      domains: ["example.com", "telegram.org"],
      ipv4_cidrs: ["91.108.4.0/22"],
    });
    expect(
      routingPolicy({ ...value, mode: "exclude" }).ipv4_cidrs,
    ).toBeUndefined();
    expect(routingPolicy({ ...value, mode: "all" }).ipv4_cidrs).toBeUndefined();
    expect(() => normalizeMask("91.108.4.0/22")).toThrow();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, v: string) => {
        memory.set(key, v);
      },
    };
    createTrafficSelection(storage).save(value);
    expect(
      routingPolicy(createTrafficSelection(storage).current()).ipv4_cidrs,
    ).toEqual(service.ipv4_cidrs);
    for (const cidr of [
      "91.108.4.1/22",
      "91.108.4.0",
      "091.108.4.0/22",
      "0.0.0.0/0",
      "127.0.0.1/32",
      "10.0.0.0/8",
      "100.64.0.0/10",
      "198.18.0.0/15",
      "198.0.0.0/8",
      "224.0.0.0/4",
      "2001:b28:f23d::/48",
    ])
      expect(() => normalizeServiceNetwork(cidr)).toThrow();
    expect(() =>
      parseTrafficCatalog({
        services: [{ ...service, ipv4_cidrs: Array(65).fill("91.108.4.0/22") }],
      }),
    ).toThrow();
  });
  it("refreshes selected preset masks only on explicit save and preserves offline choices", () => {
    const old = {
      id: "0bd811da-f080-4f25-887a-67bf534ac2c6",
      slug: "youtube",
      name: "YouTube",
      icon: "youtube",
      domains: ["youtube.com"],
    };
    const updated = { ...old, domains: ["youtube.com", "*.googlevideo.com"] };
    const value = {
      ...emptyTraffic(),
      include: { services: [old], masks: ["manual.example.com"] },
    };
    expect(refreshServices(value, []).include.services).toEqual([old]);
    expect(refreshServices(value, [updated]).include.services).toEqual([
      updated,
    ]);
    expect(value.include.services).toEqual([old]);
    expect(refreshServices(value, [updated]).exclude).toEqual(
      emptyTraffic().exclude,
    );
    expect(refreshServices(value, [updated]).include.masks).toEqual([
      "manual.example.com",
    ]);
  });
  it("normalizes exact and subdomain masks independently", () => {
    expect(normalizeMask(" YouTube.com ")).toBe("youtube.com");
    expect(normalizeMask("*.YouTube.com")).toBe("*.youtube.com");
    expect(normalizeMask("пример.рф")).toBe("xn--e1afmkfd.xn--p1ai");
    for (const mask of [
      "https://a.com",
      "a.com/path",
      "a.com:443",
      "a.*.com",
      "*.com",
      "127.0.0.1",
      "a..com",
      "-a.com",
    ])
      expect(() => normalizeMask(mask)).toThrow();
  });
  it("persists two independent lists and compiles only the active one", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    const store = createTrafficSelection(storage);
    const selected = {
      ...emptyTraffic(),
      mode: "include" as const,
      include: { services: [], masks: ["youtube.com", "*.youtube.com"] },
      exclude: { services: [], masks: ["instagram.com"] },
    };
    store.save(selected);
    expect(createTrafficSelection(storage).current()).toEqual(selected);
    expect(routingPolicy(selected).domains).toEqual([
      "youtube.com",
      "*.youtube.com",
    ]);
    expect(routingPolicy({ ...selected, mode: "exclude" }).domains).toEqual([
      "instagram.com",
    ]);
    expect(routingPolicy({ ...selected, mode: "all" }).domains).toEqual([]);
  });
  it("rejects invalid catalog masks and bounds the compiled union", () => {
    expect(() => parseTrafficCatalog({ services: [{ id: "bad" }] })).toThrow();
    expect(() =>
      routingPolicy({
        ...emptyTraffic(),
        mode: "include",
        include: {
          services: [],
          masks: Array.from({ length: 257 }, (_, i) => `s${i}.example.com`),
        },
      }),
    ).toThrow();
  });
});

it("reports only the active configured selection, and never DEMO or excluded rules", () => {
  const selection = emptyTraffic();
  selection.mode = "include";
  selection.include.masks = ["*.Example.com", "*.example.com"];
  selection.exclude.masks = ["private.example.org"];
  expect(selectionAnalytics(selection)).toEqual({
    traffic_mode: "include",
    service_ids: [],
    custom_rules: ["*.example.com"],
  });
  expect(selectionAnalytics(selection, true)).toEqual({ traffic_mode: "all" });
  expect(selectionAnalytics({ ...selection, mode: "exclude" })).toEqual({
    traffic_mode: "exclude",
  });
});

it("syncs only catalog ids and retains local masks, rejecting unknown methods", () => {
  const local = emptyTraffic();
  local.include.masks = ["private.example"];
  const available = ["wireguard"];
  const payload = { ...report(local, null, available), pending: true };
  expect(JSON.stringify(payload)).not.toContain("private.example");
  expect(
    resolveRemote(payload, local, [], available).traffic.include.masks,
  ).toEqual(local.include.masks);
  payload.rules.methods = ["unknown"];
  expect(() => resolveRemote(payload, local, [], available)).toThrow();
});
