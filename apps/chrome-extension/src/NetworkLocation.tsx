import { useEffect, useState } from "react";
import { countryName } from "./CountryPicker";
import { translate, type Language } from "./i18n";
import { locate, type PublicLocation } from "./location";

export function useNetworkLocations(
  phase: string | undefined,
  ip: string | null | undefined,
) {
  const [locations, setLocations] = useState<{
    direct: PublicLocation | null;
    vpn: PublicLocation | null;
    loading: boolean;
  }>({ direct: null, vpn: null, loading: false });
  useEffect(() => {
    const abort = new AbortController();
    setLocations({ direct: null, vpn: null, loading: true });
    if (
      phase !== "CONNECTED" &&
      phase !== "DISCONNECTED" &&
      phase !== "FAILED"
    ) {
      setLocations({ direct: null, vpn: null, loading: false });
      return () => abort.abort();
    }
    void Promise.all([
      locate(fetch, abort.signal),
      phase === "CONNECTED" && ip
        ? locate(fetch, abort.signal, ip)
        : Promise.resolve(null),
    ]).then(([direct, vpn]) => {
      if (!abort.signal.aborted) setLocations({ direct, vpn, loading: false });
    });
    return () => abort.abort();
  }, [phase, ip]);
  return locations;
}

export function NetworkLocation({
  value,
  loading,
  language,
}: {
  value: PublicLocation | null;
  loading: boolean;
  language: Language;
}) {
  const unavailable = translate("unavailable", language);
  const country = value?.country;
  return (
    <div className="connection network-location" aria-live="polite">
      {loading ? (
        <span className="loading-spinner" aria-hidden="true" />
      ) : (
        country && (
          <svg
            className="country-flag"
            width="20"
            height="20"
            viewBox="0 0 512 512"
            aria-hidden="true"
          >
            <use href={`flags/countries.svg#${country.toLowerCase()}`} />
          </svg>
        )
      )}
      <span>
        {loading
          ? "…"
          : [value?.city, country ? countryName(country, language) : null]
              .filter(Boolean)
              .join(", ") || unavailable}
      </span>
      <span>IP: {loading ? "…" : (value?.ip ?? unavailable)}</span>
    </div>
  );
}
