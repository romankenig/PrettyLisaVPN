import { target } from "./deployment";

export const connectFiles = {
  windows: "chrome-connect-windows.exe",
  macos: "chrome-connect-macos.pkg",
  linux_amd64_deb: "chrome-connect-linux-amd64.deb",
  linux_arm64_deb: "chrome-connect-linux-arm64.deb",
  linux_amd64_rpm: "chrome-connect-linux-amd64.rpm",
  linux_arm64_rpm: "chrome-connect-linux-arm64.rpm",
} as const;
export type ConnectPackage = keyof typeof connectFiles;

export function packagesFor(os: string, arch: string): ConnectPackage[] {
  if (os === "win" && ["x86-64", "arm64"].includes(arch)) return ["windows"];
  if (os === "mac") return ["macos"];
  if (os === "linux" && ["x86-64", "arm64"].includes(arch)) {
    const cpu = arch === "arm64" ? "arm64" : "amd64";
    return [`linux_${cpu}_deb`, `linux_${cpu}_rpm`];
  }
  return [];
}

// Only the matching channel's verified publisher may supply a download.
// Catalog values cannot turn this screen into an arbitrary executable link.
export function installerURL(
  catalog: unknown,
  key: ConnectPackage,
): string | null {
  const value = catalog as {
    clients?: {
      chrome?: {
        connect?: Record<
          string,
          {
            url?: unknown;
            sha256?: unknown;
            bytes?: unknown;
            signing?: unknown;
          }
        >;
      };
    };
  } | null;
  const item = value?.clients?.chrome?.connect?.[key];
  if (
    !item ||
    item.url !== `/downloads/${connectFiles[key]}` ||
    typeof item.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(item.sha256) ||
    typeof item.bytes !== "number" ||
    !Number.isSafeInteger(item.bytes) ||
    item.bytes <= 0
  )
    return null;
  if (
    key === "macos" &&
    target.api === "https://api.prettylisavpn.com" &&
    item.signing !== "notarized"
  )
    return null;
  return target.website + item.url;
}
