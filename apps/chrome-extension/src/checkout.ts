interface CountryStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(value: Record<string, unknown>): Promise<void>;
}

export async function rememberInitialCountry(
  storage: CountryStorage,
  request: typeof fetch,
  disconnected: () => boolean,
): Promise<void> {
  if (!disconnected()) return;
  try {
    const existing = (await storage.get("billingInitialCountry"))
      .billingInitialCountry;
    if (typeof existing === "string" && /^[A-Z]{2}$/.test(existing)) return;
    const response = await request("https://ipwho.is/", {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return;
    const value = await response.json();
    if (
      disconnected() &&
      value.success === true &&
      typeof value.country_code === "string" &&
      /^[A-Z]{2}$/.test(value.country_code)
    ) {
      await storage.set({ billingInitialCountry: value.country_code });
    }
  } catch {
    // Unknown country is not Russia; the selected Russian language still works.
  }
}
