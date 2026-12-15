export const reports = [
  { id: "messages", path: "/dashboard/messages", name: "Рассылки" },
  { id: "experiments", path: "/dashboard/experiments", name: "A/B-тесты" },
  { id: "servers", path: "/dashboard/", name: "Серверы" },
  { id: "backend", path: "/dashboard/backend-availability", name: "История доступности" },
  { id: "methods", path: "/dashboard/connection-methods", name: "Способы подключения" },
  { id: "services", path: "/dashboard/services", name: "Сервисы" },
  { id: "product", path: "/dashboard/product-analytics", name: "Продуктовая аналитика" },
  { id: "versions", path: "/dashboard/app-versions", name: "Версии приложений" },
] as const;
export type ReportPage = typeof reports[number]["id"];
export function reportPage(path: string): ReportPage {
  return reports.find(report => report.path.replace(/\/$/, "") === path.replace(/\/$/, ""))?.id ?? "servers";
}
