export interface PublicLocation {
  ip: string;
  country: string | null;
  city: string | null;
}

export function validIP(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value))
    return value.split(".").every((part) => Number(part) <= 255);
  if (!value.includes(":") || !/^[a-f\d:]{2,45}$/i.test(value)) return false;
  try {
    return new URL(`http://[${value}]/`).hostname !== "";
  } catch {
    return false;
  }
}

function parse(
  value: Record<string, unknown>,
  fallback: boolean,
): PublicLocation | null {
  if (
    (!fallback && value.success !== true) ||
    value.error ||
    value.bogon === true ||
    !validIP(value.ip)
  )
    return null;
  const country = fallback ? value.country : value.country_code;
  return {
    ip: value.ip,
    country:
      typeof country === "string" && /^[A-Z]{2}$/.test(country)
        ? country
        : null,
    city:
      typeof value.city === "string" &&
      value.city.trim().length > 0 &&
      value.city.length <= 120 &&
      !Array.from(value.city).some(
        (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
      )
        ? value.city.trim()
        : null,
  };
}

// Public metadata only. Never send account headers or browsing destinations.
// PAC pins these providers to the direct route; the VPN location queries only
// the IP already proven by our authenticated expected-egress check.
export async function locate(
  request: typeof fetch,
  signal: AbortSignal,
  vpnIP?: string,
): Promise<PublicLocation | null> {
  if (vpnIP !== undefined && !validIP(vpnIP)) return null;
  const observed = vpnIP ? { ip: vpnIP, country: null, city: null } : null;
  const sources: [string, boolean][] = vpnIP
    ? [[`https://ipwho.is/${encodeURIComponent(vpnIP)}`, false]]
    : [
        ["https://ipwho.is/", false],
        ["https://ipinfo.io/json", true],
      ];
  for (const [url, fallback] of sources) {
    if (signal.aborted) return null;
    try {
      const response = await request(url, {
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      });
      if (!response.ok) continue;
      const reader = response.body?.getReader();
      if (!reader) continue;
      let raw = "",
        size = 0;
      const decoder = new TextDecoder();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 16384) break;
          raw += decoder.decode(chunk.value, { stream: true });
        }
        raw += decoder.decode();
      } finally {
        await reader.cancel();
      }
      if (size > 16384) continue;
      const result = parse(JSON.parse(raw), fallback);
      if (result && (!vpnIP || result.ip === vpnIP))
        return signal.aborted ? null : result;
    } catch {
      /* Metadata failure never changes VPN state. */
    }
  }
  return signal.aborted ? null : observed;
}
