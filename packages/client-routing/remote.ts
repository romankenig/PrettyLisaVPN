import {
  routingPolicy,
  type TrafficSelection,
  type TrafficService,
} from "./traffic";

export function report(
  traffic: TrafficSelection,
  methods: readonly string[] | null,
  available: readonly string[],
) {
  return {
    available,
    rules: {
      mode: traffic.mode,
      include: traffic.include.services.map((item) => item.id),
      exclude: traffic.exclude.services.map((item) => item.id),
      automatic: traffic.automatic_route !== false,
      methods: methods ?? [],
    },
  };
}

export function resolveRemote(
  input: unknown,
  local: TrafficSelection,
  catalog: TrafficService[],
  available: readonly string[],
) {
  const { rules, pending } = input as {
    rules: ReturnType<typeof report>["rules"];
    pending: boolean;
  };
  const list = (ids: string[]) =>
    ids.map((id) => {
      const service = catalog.find((item) => item.id === id);
      if (!service) throw Error("SERVICE_UNAVAILABLE");
      return service;
    });
  if (
    pending !== true ||
    typeof rules.automatic !== "boolean" ||
    !["all", "include", "exclude"].includes(rules.mode) ||
    !Array.isArray(rules.methods) ||
    new Set(rules.methods).size !== rules.methods.length ||
    !rules.methods.every((id) => available.includes(id))
  )
    throw Error("INVALID_PREFERENCES");
  const traffic: TrafficSelection = {
    ...local,
    preset_defaults: false,
    mode: rules.mode,
    automatic_route: rules.automatic,
    include: { ...local.include, services: list(rules.include) },
    exclude: { ...local.exclude, services: list(rules.exclude) },
  };
  for (const mode of ["all", "include", "exclude"] as const)
    routingPolicy({ ...traffic, mode });
  return { traffic, methods: rules.methods };
}
