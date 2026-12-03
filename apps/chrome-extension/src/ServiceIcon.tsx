import { serviceColors, serviceIcons } from "./serviceIcons";
export function ServiceIcon({ name }: { name: string }) {
  if (serviceIcons[name])
    return (
      <svg
        aria-hidden="true"
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="currentColor"
        style={{ color: serviceColors[name] ?? serviceColors.website }}
      >
        <path d={serviceIcons[name]} />
      </svg>
    );
  const badge: Record<string, string> = {
    linkedin: "in",
    max: "M",
    yandex: "Я",
    ozon: "O",
    wildberries: "WB",
    gosuslugi: "ГУ",
    rutube: "R",
    dzen: "Д",
  };
  if (badge[name])
    return (
      <svg
        aria-hidden="true"
        width="26"
        height="26"
        viewBox="0 0 24 24"
        style={{ color: serviceColors[name] ?? serviceColors.website }}
      >
        <rect width="24" height="24" rx="6" fill="currentColor" />
        <text
          x="12"
          y="16"
          textAnchor="middle"
          fill="white"
          fontSize="11"
          fontWeight="600"
        >
          {badge[name]}
        </text>
      </svg>
    );
  return (
    <svg
      aria-hidden="true"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </svg>
  );
}
