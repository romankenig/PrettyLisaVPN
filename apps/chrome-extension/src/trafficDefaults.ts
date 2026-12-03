import {
  emptyTraffic,
  type TrafficSelection,
  type TrafficService,
} from "../../../packages/client-routing/traffic";

// Match Android TrafficPolicy defaults. Never replace an explicitly saved list.
export const includeDefaults = ["youtube", "telegram"];
export const excludeDefaults = [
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
];
export function seedDefaults(
  value: TrafficSelection,
  catalog: TrafficService[],
): TrafficSelection {
  if (!value.preset_defaults) return value;
  const bySlug = new Map(catalog.map((service) => [service.slug, service]));
  if (
    ![...includeDefaults, ...excludeDefaults].every((slug) => bySlug.has(slug))
  )
    return value;
  return {
    ...value,
    preset_defaults: false,
    include: {
      ...value.include,
      services: includeDefaults.map((slug) => bySlug.get(slug)!),
    },
    exclude: {
      ...value.exclude,
      services: excludeDefaults.map((slug) => bySlug.get(slug)!),
    },
  };
}
export function initialTraffic(): TrafficSelection {
  return { ...emptyTraffic(), preset_defaults: true };
}
