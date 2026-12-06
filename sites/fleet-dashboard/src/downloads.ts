export const PLATFORMS = ["android", "windows", "chrome", "ios", "macos"] as const;
export type Platform = typeof PLATFORMS[number];
export const platformNames: Record<Platform, string> = { android: "Android", windows: "Windows", chrome: "Chrome Extension", ios: "iOS", macos: "macOS" };
export const packageLabels: Record<Platform, string> = { android: "APK", windows: "EXE", chrome: "ZIP", ios: "ZIP", macos: "ZIP" };
export const installNotes: Record<Platform, string> = {
  android: "Установите APK поверх приложения.",
  windows: "Сохраните и запустите установщик EXE.",
  chrome: "Распакуйте ZIP. В chrome://extensions включите режим разработчика и выберите «Загрузить распакованное расширение». Защита действует только в Chrome.",
  ios: "Для Appetize и Apple Simulator скачайте ZIP «Симулятор» (iOS 17+). Для установки сборки «iPhone» нужны подпись и профиль Apple. Симулятор предназначен для проверки интерфейса; работа реального VPN на устройстве пока не подтверждена.",
  macos: "Неподписанная сборка приложения. Для работы VPN нужны подпись Apple и разрешения Network Extension. Работа VPN на Mac пока не подтверждена.",
};
export const downloadUrls: Record<Platform, string> = {
  android: "/dashboard/downloads/android.apk",
  windows: "/dashboard/downloads/windows.exe",
  chrome: "/dashboard/downloads/chrome-extension.zip",
  ios: "/dashboard/downloads/ios-unsigned.zip",
  macos: "/dashboard/downloads/macos-unsigned.zip",
};
export const sourceUrls: Partial<Record<Platform, string>> = {
  chrome: "/dashboard/downloads/chrome-sources.tar.gz",
  android: "/dashboard/downloads/android-sources.tar.gz",
  windows: "/dashboard/downloads/windows-sources.tar.gz",
  ios: "/dashboard/downloads/ios-sources.tar.gz",
  macos: "/dashboard/downloads/macos-sources.tar.gz",
};
export const chromeInstallerUrl = "/dashboard/downloads/chrome-setup.exe";
export const chromeInstallerNote = "Запустите EXE: он установит расширение и все компоненты подключения. Затем добавьте подготовленную папку в chrome://extensions по инструкции установщика. Права администратора не нужны. ZIP — дополнительный вариант.";
export const simulatorUrl = "/dashboard/downloads/ios-simulator.zip";
export type Client = { version: string; published_at: string; bytes: number; has_sources?: true; has_simulator?: true; installer_bytes?: number; abi?: "arm64-v8a" };
export type Clients = Partial<Record<Platform, Client>>;

export const CHANNELS = ["production", "testing"] as const;
export type Channel = typeof CHANNELS[number];
export const channelNames: Record<Channel, string> = { production: "Продакшен", testing: "Тестовый контур" };
export const channelBackends: Record<Channel, string> = {
  production: "https://api.prettylisavpn.com",
  testing: "https://api.test.prettylisavpn.com",
};
export type DownloadCatalog = { clients: Clients; unavailable: boolean };
export type DownloadCatalogs = Record<Channel, DownloadCatalog>;
export function channelUrl(channel: Channel, url: string): string {
  if (!/^\/dashboard\/downloads\/[a-z0-9.-]+$/.test(url)) throw new Error("Invalid download path");
  return url.replace("/dashboard/downloads/", `/dashboard/downloads/${channel}/`);
}

export async function loadCatalogs(fetcher: typeof fetch = fetch): Promise<DownloadCatalogs> {
  const result = await Promise.all(CHANNELS.map(async channel => {
    try {
      const response = await fetcher(channelUrl(channel, "/dashboard/downloads/index.json"), { cache: "no-store" });
      if (!response.ok) throw new Error("Download catalog unavailable");
      return { clients: readClients(await response.json(), channel), unavailable: false };
    } catch { return { clients: {}, unavailable: true }; }
  }));
  return { production: result[0], testing: result[1] };
}

export function readClients(value: unknown, channel?: Channel): Clients {
  if (!value || typeof value !== "object" || !("schema" in value) || value.schema !== 1 || !("clients" in value) || !value.clients || typeof value.clients !== "object") throw new Error("Invalid download catalog");
  const result: Clients = {};
  for (const platform of PLATFORMS) {
    const item = (value.clients as Record<string, unknown>)[platform];
    if (!item || typeof item !== "object") continue;
    const client = item as Record<string, unknown>;
    // Older production publications predate the backend field. Test builds must
    // positively identify their API; never offer the other channel as a fallback.
    if (channel && client.backend !== channelBackends[channel] && !(channel === "production" && client.backend === undefined)) continue;
    if (typeof client.version !== "string" || !/^\d+\.\d+\.\d+$/.test(client.version) || typeof client.published_at !== "string" || !Number.isFinite(Date.parse(client.published_at)) || typeof client.bytes !== "number" || client.bytes <= 0) continue;
    if ((platform === "ios" || platform === "macos") && client.package_kind !== "unsigned-app") continue;
    if (platform === "chrome" && client.package_kind !== "unpacked-extension") continue;
    result[platform] = { version: client.version, published_at: client.published_at, bytes: client.bytes };
    if (platform === "chrome" && client.installer_url === chromeInstallerUrl && typeof client.installer_sha256 === "string" && /^[a-f0-9]{64}$/.test(client.installer_sha256) && typeof client.installer_bytes === "number" && Number.isFinite(client.installer_bytes) && client.installer_bytes > 0) result[platform]!.installer_bytes = client.installer_bytes;
    if (platform === "android" && client.abi === "arm64-v8a") result[platform]!.abi = "arm64-v8a";
    if (platform === "ios" && client.simulator_url === simulatorUrl && typeof client.simulator_sha256 === "string" && /^[a-f0-9]{64}$/.test(client.simulator_sha256) && typeof client.simulator_bytes === "number" && client.simulator_bytes > 0) result[platform]!.has_simulator = true;
    if (sourceUrls[platform] && client.sources_url === sourceUrls[platform] && typeof client.sources_sha256 === "string" && /^[a-f0-9]{64}$/.test(client.sources_sha256)) result[platform]!.has_sources = true;
  }
  return result;
}
