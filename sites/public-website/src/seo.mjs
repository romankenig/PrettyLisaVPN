import { languages, legalKeys, platforms, routeFor } from "./structure.mjs";

export const publicOrigin = "https://prettylisavpn.com";
export const indexableRoutes = new Set(
  languages.flatMap((language) =>
    [
      "/",
      ...platforms
        .filter((platform) => platform.file)
        .map((platform) => `/download/${platform.id}/`),
      ...legalKeys.map((key) => `/legal/${key}/`),
    ].map((route) => routeFor(language, route)),
  ),
);

export function sitemap() {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...indexableRoutes].map((route) => `  <url><loc>${publicOrigin}${route}</loc></url>`).join("\n")}\n</urlset>\n`;
}

// Account and placeholder pages stay crawlable so crawlers can read their noindex.
// Authentication, not robots.txt, protects private data.
export const publicRobots = `User-agent: *\nDisallow: /api/\nDisallow: /vpn/\nDisallow: /dashboard/\nDisallow: /downloads/\nSitemap: ${publicOrigin}/sitemap.xml\n`;
export const previewRobots = "User-agent: *\nDisallow: /\n";
