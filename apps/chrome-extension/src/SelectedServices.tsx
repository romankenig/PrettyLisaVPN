import { useEffect, useRef, useState } from "react";
import type { TrafficList } from "../../../packages/client-routing/traffic";
import { ServiceIcon } from "./ServiceIcon";
import { serviceIcons } from "./serviceIcons";
const badges = new Set([
  "linkedin",
  "max",
  "yandex",
  "ozon",
  "wildberries",
  "gosuslugi",
  "rutube",
  "dzen",
]);
export function SelectedServices({
  list,
  label,
}: {
  list: TrafficList;
  label: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver((entries) =>
      setWidth(entries[0].contentRect.width),
    );
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, []);
  const icons = list.services.filter(
    (s) => serviceIcons[s.icon] || badges.has(s.icon),
  );
  const capacity = Math.max(0, Math.floor((width - 24) / 24));
  const more =
    icons.length > capacity ||
    icons.length < list.services.length ||
    list.masks.length > 0;
  return (
    <div
      ref={row}
      className="selected-service-icons"
      role="img"
      aria-label={
        label +
        ": " +
        [...list.services.map((s) => s.name), ...list.masks].join(", ")
      }
    >
      {icons.slice(0, capacity).map((service) => (
        <span key={service.id} title={service.name}>
          <ServiceIcon name={service.icon} />
        </span>
      ))}
      {more && <span aria-hidden="true">…</span>}
    </div>
  );
}
