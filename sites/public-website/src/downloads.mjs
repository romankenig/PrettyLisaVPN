// Binary/source URLs are fixed allowlisted paths. Ignore redirect URLs in metadata.
export function releaseMetadata(index, platform, language = "en", abi) {
  if (!["android", "windows", "chrome", "android-tv"].includes(platform) || index?.schema !== 1)
    return null;
  const client = index.clients?.[platform];
  let data = client;
  if (platform === "android-tv") {
    if (!["arm64-v8a", "armeabi-v7a", "x86", "x86_64"].includes(abi)) return null;
    const variant = client?.variants?.[abi];
    if (!variant) return null;
    data = { version: client.version, bytes: variant.bytes, sha256: variant.sha256 };
  }
  if (
    !data ||
    !/^\d+\.\d+\.\d+$/.test(data.version) ||
    !/^[a-f0-9]{64}$/.test(data.sha256) ||
    !Number.isSafeInteger(data.bytes) ||
    data.bytes <= 0
  )
    return null;
  return {
    version: data.version,
    size: new Intl.NumberFormat(language, {
      style: "unit",
      unit: "megabyte",
      maximumFractionDigits: 1,
    }).format(data.bytes / 1_000_000),
    sha256: data.sha256,
  };
}
