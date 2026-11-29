// Keep local previews and the testing host out of production analytics.
if (window.location.hostname === "prettylisavpn.com") {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.gtag("js", new Date());

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D";
  document.head.appendChild(script);
}
