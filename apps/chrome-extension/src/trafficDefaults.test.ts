import { describe, expect, it } from "vitest";
import {
  initialTraffic,
  seedDefaults,
  includeDefaults,
  excludeDefaults,
} from "./trafficDefaults";
import { serviceGroups } from "./serviceGroups";
import type { TrafficService } from "../../../packages/client-routing/traffic";
const catalog: TrafficService[] = [...includeDefaults, ...excludeDefaults].map(
  (slug, i) => ({
    id: String(i),
    slug,
    icon: slug,
    name: slug === "youtube" ? "YouTube" : slug,
    domains: [slug + ".com"],
    category: i < 2 ? "popular" : "whitelist",
    popularity_rank: i,
  }),
);
describe("Android service selection parity", () => {
  it("seeds both lists once without changing the traffic mode", () => {
    const result = seedDefaults(initialTraffic(), catalog);
    expect(result.mode).toBe("all");
    expect(result.include.services.map((s) => s.slug)).toEqual(includeDefaults);
    expect(result.exclude.services.map((s) => s.slug)).toEqual(excludeDefaults);
    result.include.services = [];
    expect(seedDefaults(result, catalog).include.services).toEqual([]);
  });
  it("preserves existing choices and retries defaults on an incomplete catalog", () => {
    const pending = initialTraffic();
    expect(seedDefaults(pending, catalog.slice(0, 2))).toBe(pending);
    const saved = { ...pending, preset_defaults: false };
    expect(seedDefaults(saved, catalog)).toBe(saved);
  });
  it("groups selected, regional top ten, and others without duplication", () => {
    const groups = serviceGroups(catalog, "exclude", "ru", [catalog[0].id]);
    expect(groups[0].services.map((s) => s.slug)).toEqual(["youtube"]);
    expect(groups[1].services.map((s) => s.slug)).toEqual(excludeDefaults);
    expect(groups[2].services.map((s) => s.slug)).toEqual(["telegram"]);
    expect(
      serviceGroups(catalog, "exclude", "en")[1].services.map((s) => s.slug),
    ).toEqual(includeDefaults);
  });
  it("sorts names with the locale collator and keeps service capitalization", () => {
    const services = [catalog[0], { ...catalog[1], name: "Telegram" }];
    expect(
      serviceGroups(
        services,
        "include",
        "ru",
        services.map((s) => s.id),
      )[0].services.map((s) => s.name),
    ).toEqual(["Telegram", "YouTube"]);
  });
});
