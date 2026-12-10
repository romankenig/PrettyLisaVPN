import { useEffect, useState } from "react";
import { translate, type Language } from "./i18n";
import { target } from "./deployment";
import { installerURL, packagesFor, type ConnectPackage } from "./setup";

export function ConnectionSetup({
  language,
  check,
  disconnect,
}: {
  language: Language;
  check(): Promise<unknown>;
  disconnect?: () => void;
}) {
  const t = (key: Parameters<typeof translate>[0]) => translate(key, language);
  const [packages, setPackages] = useState<ConnectPackage[] | null>(null);
  const [catalog, setCatalog] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    void chrome.runtime
      .getPlatformInfo()
      .then(({ os, arch }) => setPackages(packagesFor(os, arch)));
    const abort = new AbortController();
    void fetch(target.website + "/downloads/index.json", {
      cache: "no-store",
      credentials: "omit",
      signal: abort.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(setCatalog)
      .catch(() => undefined);
    return () => abort.abort();
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        await check();
      } catch {
        /* Retry only while the setup screen is open. */
      }
      if (!stopped) timer = setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [check]);
  return (
    <section
      className="card connection-setup product-name"
      aria-labelledby="setup-title"
    >
      <h1 id="setup-title">{t("setupTitle")}</h1>
      <p>{t("setupIntro")}</p>
      <ol>
        <li>{t("setupDownload")}</li>
        <li>{t("setupOpen")}</li>
        <li>{t("setupResume")}</li>
      </ol>
      {disconnect && (
        <button className="secondary" onClick={disconnect}>
          {t("disconnect")}
        </button>
      )}
      {packages?.map((key) => {
        const url = installerURL(catalog, key);
        const suffix = key.startsWith("linux")
          ? key.endsWith("deb")
            ? " · Ubuntu / Debian (.deb)"
            : " · Fedora / RHEL (.rpm)"
          : "";
        return (
          <div key={key}>
            {url ? (
              <a
                className="primary setup-download"
                href={url}
                target="_blank"
                rel="noreferrer"
              >
                {t(
                  key === "macos" && target.api.includes(".test.")
                    ? "setupTestInstaller"
                    : "setupInstaller",
                )}
                {suffix}
              </a>
            ) : (
              <p role="status">
                {t(key === "macos" ? "setupMacPending" : "setupUnavailable")}
                {suffix}
              </p>
            )}
          </div>
        );
      })}
      {packages?.length === 0 && <p>{t("setupUnsupported")}</p>}
      <p className="setup-status" role="status">
        {t("setupWaiting")}
      </p>
      <button
        className="secondary"
        disabled={checking}
        onClick={() => {
          setChecking(true);
          void check()
            .catch(() => undefined)
            .finally(() => setChecking(false));
        }}
      >
        {t("setupCheck")}
      </button>
    </section>
  );
}
