// Keep local previews and the testing host out of production analytics.
if (window.location.hostname === "prettylisavpn.com") {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.gtag("js", new Date());

  const publicPage = !/^\/(?:[a-z]{2}\/)?(?:account|payment)(?:\/|$)/i.test(
    window.location.pathname,
  );
  if (publicPage) {
    window.gtag("config", "AW-986263541", {
      allow_ad_personalization_signals: false,
      page_location: window.location.origin + window.location.pathname,
      page_referrer: "",
    });
    // Manual Google Ads page-view action.
    window.gtag("event", "conversion", {
      send_to: "AW-986263541/aWRJCKzBv8sdEPXfpNYD",
      value: 1.0,
      currency: "USD",
    });
    const ads = document.createElement("script");
    ads.async = true;
    ads.src = "https://www.googletagmanager.com/gtag/js?id=AW-986263541";
    document.head.appendChild(ads);
  }

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D";
  document.head.appendChild(script);
}
