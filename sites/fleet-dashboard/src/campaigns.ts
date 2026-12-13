export const campaignPlatforms: Record<string, { name: string; minimum: string }> = {
  WINDOWS: { name: "Windows", minimum: "0.31.0" }, ANDROID: { name: "Android", minimum: "0.30.0" },
  IOS: { name: "iOS", minimum: "0.6.0" }, MACOS: { name: "macOS", minimum: "0.5.0" },
  CHROME_EXTENSION: { name: "Chrome Extension", minimum: "1.3.0" },
};
export type Mode = "ONCE" | "NEXT_VISIT" | "REQUIRE_LINK";
export type Content = { title: string; blocks: ({ type: "paragraph"; text: string } | { type: "list"; items: string[] })[]; fallback_text: string; dismiss_label: string; links: { label: string; url: string }[]; primary_action?: { type: string; label: string } | null };
export type Publication = {
  id: string; revision: number; schema_version: number; dismissal_mode: Mode; kind: string;
  redisplay_after_ack: boolean; priority: number; starts_at: string | null; expires_at: string | null;
  user_ids: string[] | null; plans: string[] | null;
  platforms: Record<string, { min_version: string; max_version_exclusive?: string | null }>;
  default_locale: string; localizations: Record<string, Content>;
};
export type CampaignSummary = { started_at?: string | null; ended_at?: string | null; audience_count?: number | null; audience_captured_at?: string | null; id: string; name: string; version: number; status: string; published: boolean; delivered: number; acknowledged: number | null; acted?: number; dismissal_mode: Mode; starts_at: string | null; expires_at: string | null; updated_at: string };
export type CampaignTimelineData = { starts_at: string; ends_at: string | null; observed_until: string; generated_at: string; points: { at: string; delivered: number; acknowledged: number | null; acted?: number }[] };
export type Campaign = CampaignSummary & { timeline?: CampaignTimelineData | null; publication: Publication; tests: { message_id: string; user_id: string; version: number; created_at: string }[] };
export function campaignPeriod(item: Pick<CampaignSummary, "status" | "started_at" | "ended_at" | "starts_at" | "expires_at">) {
  const format = (at: string) => new Date(at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" });
  const upcoming = item.status === "SCHEDULED";
  const active = item.status === "PUBLISHED";
  const start = item.started_at ? format(item.started_at)
    : upcoming && item.starts_at ? "план " + format(item.starts_at)
    : item.status === "WITHDRAWN" && item.started_at === null ? "не запускалась" : "—";
  const end = item.ended_at ? format(item.ended_at)
    : (active || upcoming) && item.expires_at ? "план " + format(item.expires_at)
    : active ? "бессрочно" : "—";
  return [start, end];
}
export const modeLabels: Record<Mode, string> = { ONCE: "Однократно", NEXT_VISIT: "При каждом запуске", REQUIRE_LINK: "До перехода по ссылке" };
export const statusLabels: Record<string, string> = { DRAFT: "Черновик", PUBLISHED: "Опубликована", SCHEDULED: "Запланирована", EXPIRED: "Завершена", WITHDRAWN: "Отозвана" };
export function newPublication(id: string): Publication {
  return { id, revision: 1, schema_version: 2, dismissal_mode: "ONCE", kind: "announcement", redisplay_after_ack: true, priority: 0, starts_at: null, expires_at: null, user_ids: null, plans: null,
    platforms: { WINDOWS: { min_version: "0.31.0" }, ANDROID: { min_version: "0.30.0" } }, default_locale: "ru",
    localizations: { ru: { title: "", blocks: [{ type: "paragraph", text: "" }], fallback_text: "", dismiss_label: "Понятно", links: [] } } };
}
export function acknowledgementRate(delivered: number, acknowledged: number | null): string {
  return acknowledged === null || delivered === 0 ? "—" : `${(100 * acknowledged / delivered).toFixed(1)}%`;
}
const errors: Record<string, string> = {
  CAMPAIGN_CHANGED: "Черновик изменён в другом окне. Откройте его заново перед продолжением.",
  CAMPAIGN_IMMUTABLE: "Рассылка уже опубликована. Создайте копию для нового сообщения.",
  CAMPAIGN_EXPIRED: "Дата окончания уже прошла.", CAMPAIGN_RECIPIENT_UNAVAILABLE: "Проверьте UUID получателя: нужен существующий активный зарегистрированный аккаунт, не DEMO.",
  CAMPAIGN_VALIDATION_ERROR: "Проверьте поля: название, текст, локали, UUID, HTTPS-ссылки, диапазоны версий и сроки. Пустая аудитория недопустима.",
  CAMPAIGN_AUTHENTICATION_REQUIRED: "Управление рассылками недоступно: требуется настройка доступа на сервере.",
  CAMPAIGN_REQUEST_FORBIDDEN: "Запрос отклонён. Откройте страницу непосредственно в кабинете отчётности.",
  CAMPAIGN_NOT_FOUND: "Рассылка не найдена.", CAMPAIGNS_UNAVAILABLE: "Сервис рассылок временно недоступен.",
};
export async function campaignRequest<T>(path = "", method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/dashboard/api/message-campaigns${path}`, { method, cache: "no-store", credentials: "same-origin", headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-PrettyLisaVPN-Action": "campaigns" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json().catch(() => null);
  if (!response.ok || value === null) throw new Error(errors[value?.error?.code] ?? "Не удалось выполнить запрос. Обновите список перед повтором действия.");
  return value as T;
}
