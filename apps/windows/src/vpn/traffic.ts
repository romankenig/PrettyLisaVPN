export * from "../../../../packages/client-routing/traffic";
import {
  parseTrafficCatalog,
  type TrafficSelection,
  type TrafficService,
} from "../../../../packages/client-routing/traffic";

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

export function recommendedExclusions(
  catalog: TrafficService[],
): TrafficService[] | null {
  const available = parseTrafficCatalog({ services: catalog });
  const services = excludeDefaults.map((slug) =>
    available.find((service) => service.slug === slug),
  );
  return services.every((service): service is TrafficService => !!service)
    ? services
    : null;
}

/** Windows defaults match Android/Chrome, without changing their shared runtime. */
export function seedTrafficDefaults(
  value: TrafficSelection,
  catalog: TrafficService[],
): TrafficSelection {
  if (!value.preset_defaults) return value;
  const available = parseTrafficCatalog({ services: catalog });
  const include = ["youtube", "telegram"].map((slug) =>
    available.find((service) => service.slug === slug),
  );
  const exclude = recommendedExclusions(available);
  if (
    !exclude ||
    !include.every((service): service is TrafficService => !!service)
  )
    return value;
  return {
    ...value,
    preset_defaults: false,
    include: { ...value.include, services: include },
    exclude: { ...value.exclude, services: exclude },
  };
}
