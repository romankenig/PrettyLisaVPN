"""Serve the built website with an isolated production proxy and dummy binaries."""

import subprocess
import tempfile
import time
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]
IMAGE = (
    "caddy:2.10.2-alpine@sha256:"
    "4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d"
)


def docker(*args, check=True):
    return subprocess.run(
        ["docker", *args], check=check, capture_output=True, text=True, timeout=90
    )


class PublicWebsiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dist = ROOT / "sites/public-website/dist"
        if not (cls.dist / "index.html").is_file():
            raise RuntimeError("Build the website before testing Caddy")
        cls.temp = tempfile.TemporaryDirectory(prefix="pl-public-test-")
        cls.addClassCleanup(cls.temp.cleanup)
        downloads = Path(cls.temp.name) / "downloads/current"
        downloads.mkdir(parents=True)
        for name in (
            "android.apk",
            "android-tv.apk",
            "android-tv-arm32.apk",
            "android-tv-x86.apk",
            "android-tv-x64.apk",
            "android-tv-sources.tar.gz",
            "windows.exe",
            "chrome-extension.zip",
            "android-sources.tar.gz",
            "chrome-connect-windows.exe",
            "chrome-connect-macos.pkg",
            "chrome-connect-linux-amd64.deb",
            "chrome-connect-linux-arm64.deb",
            "chrome-connect-linux-amd64.rpm",
            "chrome-connect-linux-arm64.rpm",
            "chrome-sources.tar.gz",
            "windows-sources.tar.gz",
            "windows-licenses.txt",
            "index.json",
        ):
            (downloads / name).write_text("verified-client-fixture")
        (Path(cls.temp.name) / "private.txt").write_text("private-marker")
        config = (ROOT / "infra/deployment/Caddyfile").read_text()
        public = config.split("{$PUBLIC_WEBSITE_DOMAIN:prettylisavpn.com} {", 1)[
            1
        ].split("{$API_DOMAIN}", 1)[0]
        public = public.replace("backend:8000", "127.0.0.1:8000")
        (Path(cls.temp.name) / "Caddyfile").write_text(
            ":8080 {" + public + '\n:8000 {\nrespond "payment-return-stub" 200\n}\n'
        )
        cls.name = "pl-public-website-test-" + uuid4().hex[:12]
        cls.addClassCleanup(docker, "rm", "-f", cls.name, check=False)
        docker(
            "run",
            "-d",
            "--name",
            cls.name,
            "--network=none",
            "-v",
            f"{cls.temp.name}:/etc/caddy/test:ro",
            "-v",
            f"{cls.dist}:/srv/public-website/current:ro",
            "-v",
            f"{Path(cls.temp.name) / 'downloads'}:/srv/client-downloads:ro",
            IMAGE,
            "caddy",
            "run",
            "--config",
            "/etc/caddy/test/Caddyfile",
            "--adapter",
            "caddyfile",
        )
        for _ in range(30):
            if "200 OK" in cls.request("/").stderr:
                return
            time.sleep(0.2)
        raise AssertionError("Isolated Caddy did not serve the website")

    @classmethod
    def request(cls, path, *options):
        return docker(
            "exec",
            cls.name,
            "wget",
            "-S",
            "-O",
            "-",
            *options,
            "http://127.0.0.1:8080" + path,
            check=False,
        )

    def test_all_pages_assets_and_headers(self):
        for page in self.dist.rglob("index.html"):
            route = "/" + page.parent.relative_to(self.dist).as_posix().strip(".")
            route = route.rstrip("/") + "/"
            with self.subTest(route=route):
                result = self.request(route)
                self.assertIn("200 OK", result.stderr)
                self.assertIn("PrettyLisaVPN", result.stdout)
                self.assertIn("noindex, nofollow", result.stderr)
                self.assertIn("no-store", result.stderr)
                self.assertIn("form-action 'none'", result.stderr)
                self.assertIn("https://www.googletagmanager.com", result.stderr)
                self.assertIn("https://*.google-analytics.com", result.stderr)
                self.assertNotIn("unsafe-inline", result.stderr)
                self.assertNotIn("unsafe-eval", result.stderr)
        for asset in (
            "app.js",
            "google-tag.js",
            "yandex-metrika.js",
            "downloads.mjs",
            "style.css",
            "lock.svg",
            "favicon-light.svg",
            "favicon-dark.svg",
            "Rubik.ttf",
            "screenshots/android-home.png",
        ):
            # --spider checks headers without decoding binary fonts as text.
            result = self.request("/assets/" + asset, "--spider")
            self.assertIn("200 OK", result.stderr)
        self.assertIn("text/javascript", self.request("/assets/downloads.mjs").stderr)

    def test_client_files_are_public_but_dashboard_is_not(self):
        for name in (
            "android.apk",
            "android-tv.apk",
            "android-tv-arm32.apk",
            "android-tv-x86.apk",
            "android-tv-x64.apk",
            "android-tv-sources.tar.gz",
            "android-sources.tar.gz",
            "chrome-connect-windows.exe",
            "chrome-connect-macos.pkg",
            "chrome-connect-linux-amd64.deb",
            "chrome-connect-linux-arm64.deb",
            "chrome-connect-linux-amd64.rpm",
            "chrome-connect-linux-arm64.rpm",
            "chrome-sources.tar.gz",
            "windows.exe",
            "windows-sources.tar.gz",
            "windows-licenses.txt",
            "index.json",
        ):
            result = self.request("/downloads/" + name)
            self.assertIn("200 OK", result.stderr)
            self.assertEqual(result.stdout, "verified-client-fixture")
            self.assertIn("no-store", result.stderr)
            self.assertIn("noindex, nofollow", result.stderr)
            if name.endswith((".apk", ".exe", ".tar.gz", ".pkg", ".deb", ".rpm")):
                self.assertIn("Content-Disposition: attachment", result.stderr)
            self.assertIn(
                "404 Not Found",
                self.request("/downloads/" + name, "--post-data=private-marker").stderr,
            )

    def test_chrome_download_is_unavailable(self):
        for name in ("chrome-extension.zip",):
            self.assertIn("404 Not Found", self.request("/downloads/" + name).stderr)

    def test_production_sitemap_and_indexing_boundaries(self):
        host = "--header=Host: prettylisavpn.com"
        response = self.request("/sitemap.xml", host)
        self.assertIn("200 OK", response.stderr)
        self.assertRegex(response.stderr, r"Content-Type: (application|text)/xml")
        self.assertNotIn("noindex", response.stderr)
        document = ET.fromstring(response.stdout)
        urls = [item.text for item in document.findall("{*}url/{*}loc")]
        self.assertEqual(len(urls), 48)
        self.assertEqual(len(set(urls)), 48)
        paths = set()
        for url in urls:
            parts = urlsplit(url)
            self.assertEqual(parts.scheme, "https")
            self.assertEqual(parts.netloc, "prettylisavpn.com")
            self.assertFalse(parts.query or parts.fragment)
            paths.add(parts.path)
            with self.subTest(url=url):
                result = self.request(parts.path, host)
                self.assertIn("200 OK", result.stderr)
                self.assertNotIn("noindex", result.stderr + result.stdout)
                self.assertIn(f'rel="canonical" href="{url}"', result.stdout)
                head = self.request(parts.path, host, "--spider")
                self.assertIn("200 OK", head.stderr)
                self.assertNotIn("noindex", head.stderr)
        # Every excluded generated page must keep both header and HTML noindex.
        for page in self.dist.rglob("index.html"):
            route = "/" + page.parent.relative_to(self.dist).as_posix().strip(".")
            route = route.rstrip("/") + "/"
            if route in paths:
                continue
            with self.subTest(excluded=route):
                result = self.request(route, host)
                self.assertIn("noindex, nofollow", result.stderr)
                self.assertIn('content="noindex,nofollow"', result.stdout)
        robots = self.request("/robots.txt", host)
        self.assertIn("200 OK", robots.stderr)
        self.assertNotIn("Disallow: /\n", robots.stdout)
        self.assertIn("Sitemap: https://prettylisavpn.com/sitemap.xml", robots.stdout)
        for route in (
            "/build-identity.json",
            "/downloads/index.json",
            "/api/billing/catalog",
            "/payment/success",
            "/en/index.html",
        ):
            self.assertIn("noindex, nofollow", self.request(route, host).stderr)
        # Campaign/query URLs use the clean canonical, never identifiers from the URL.
        result = self.request("/download/android/?utm_source=test", host)
        self.assertNotIn("noindex", result.stderr + result.stdout)
        self.assertNotIn("utm_source", result.stdout)

    def test_testing_host_keeps_all_search_robots_out(self):
        host = "--header=Host: test.prettylisavpn.com"
        response = self.request("/robots.txt", host)
        self.assertEqual(response.stdout, "User-agent: *\nDisallow: /\n")
        for route in ("/", "/en/", "/download/android/", "/sitemap.xml"):
            self.assertIn("noindex, nofollow", self.request(route, host).stderr)

    def test_account_pages_remain_unframeable(self):
        for route in ("/account/", "/en/account/success/", "/zh/account/failure/"):
            result = self.request(route, "--header=Host: prettylisavpn.com")
            self.assertIn("frame-ancestors 'none'", result.stderr)
            self.assertNotIn("/assets/yandex-metrika.js", result.stdout)
            self.assertNotIn("/assets/yandex-noscript.gif", result.stdout)

    def test_yandex_noscript_is_production_only_and_never_forwards_queries(self):
        result = docker(
            "exec",
            self.name,
            "sh",
            "-c",
            "printf 'GET /assets/yandex-noscript.gif?secret=private-marker HTTP/1.0\\r\\n"
            "Host: prettylisavpn.com\\r\\n\\r\\n' | nc -w 2 127.0.0.1 8080",
        )
        self.assertIn("302 Found", result.stdout)
        self.assertIn("Location: https://mc.yandex.ru/watch/114764646", result.stdout)
        self.assertNotIn("private-marker", result.stdout)
        for host in ("test.prettylisavpn.com", "localhost"):
            result = self.request(
                "/assets/yandex-noscript.gif", "--header=Host: " + host
            )
            self.assertIn("204 No Content", result.stderr)
            self.assertNotIn("Location:", result.stderr)

    def test_yandex_ownership_verification(self):
        route = "/yandex_457093ed2da9a3f7.html"
        host = "--header=Host: prettylisavpn.com"
        expected = (self.dist / route.lstrip("/")).read_text()
        result = self.request(route, host)
        self.assertIn("200 OK", result.stderr)
        self.assertIn("Content-Type: text/html", result.stderr)
        self.assertIn("noindex, nofollow", result.stderr)
        self.assertEqual(result.stdout, expected)
        self.assertIn("<body>Verification: 457093ed2da9a3f7</body>", result.stdout)
        self.assertIn("200 OK", self.request(route, host, "--spider").stderr)
        self.assertIn(
            "404 Not Found", self.request(route, host, "--post-data=unused").stderr
        )
        for other in ("/yandex_wrong.html", "/public" + route):
            self.assertIn("404 Not Found", self.request(other, host).stderr)

    def test_cardlink_merchant_verification(self):
        result = self.request("/shop-verification-xO2ZZeK02A.txt")
        self.assertIn("200 OK", result.stderr)
        self.assertIn("Content-Type: text/plain", result.stderr)
        self.assertEqual(result.stdout.strip(), "shop-verification-xO2ZZeK02A")
        for route in (
            "/shop-verification-wrong.txt",
            "/public/shop-verification-xO2ZZeK02A.txt",
        ):
            self.assertIn("404 Not Found", self.request(route).stderr)

    def test_browser_probe_is_the_only_extra_api_path_on_the_public_site(self):
        probe = "/vpn/sessions/11111111-1111-4111-8111-111111111111/probe"
        response = self.request(probe)
        self.assertIn("200 OK", response.stderr)
        self.assertIn("payment-return-stub", response.stdout)
        self.assertIn("no-store", response.stderr)
        self.assertIn(
            "404 Not Found", self.request(probe, "--post-data=private-marker").stderr
        )
        for route in (
            "/vpn/sessions/current",
            "/vpn/sessions",
            "/me",
            "/auth/verify-otp",
        ):
            self.assertIn("404 Not Found", self.request(route).stderr)

    def test_billing_portal_routes_and_public_catalog_are_explicit(self):
        for route in (
            "/api/web/billing/overview",
            "/api/web/billing/exchange",
            "/api/billing/catalog",
            "/api/payments/platega/callback",
        ):
            response = self.request(route)
            self.assertIn("200 OK", response.stderr)
            self.assertIn("payment-return-stub", response.stdout)
        self.assertIn("200 OK", self.request("/account/").stderr)
        for prefix in ("", "/en", "/de", "/fr", "/es", "/zh"):
            self.assertIn(
                "200 OK", self.request(prefix + "/account/unavailable/").stderr
            )
        self.assertIn(
            "404 Not Found",
            self.request("/account/", "--post-data=private-marker").stderr,
        )

    def test_private_paths_and_removed_provider_stay_closed(self):
        for route in (
            "/api/me",
            "/openapi.json",
            "/dashboard/",
            "/dashboard/downloads/android.apk",
            "/1plat.txt",
            "/api/payments/1plat/callback",
            "/Caddyfile",
            "/_headers",
            "/deployment.env",
            "/private.txt",
            "/unknown/",
            "/downloads/",
            "/downloads/private.txt",
            "/downloads/../private.txt",
            "/en/deployment.env",
            "/plans/",
            "/readiness/",
        ):
            for options in ((), ("--post-data=private-marker",)):
                with self.subTest(route=route, options=options):
                    result = self.request(route, *options)
                    self.assertIn("404 Not Found", result.stderr)
                    self.assertNotIn("private-marker", result.stdout)

    def test_payment_is_disabled_and_returns_remain_routed(self):
        for route in ("/checkout", "/checkout/?approved=true"):
            result = self.request(route, "--post-data=approved=true")
            self.assertIn("503 Service Unavailable", result.stderr)
        for route in (
            "/payment/success",
            "/payment/failure",
            "/payment/assets/style.css",
            "/api/payments/cardlink/callback",
        ):
            result = self.request(route)
            self.assertIn("200 OK", result.stderr)
            self.assertEqual("payment-return-stub", result.stdout)
        for route in (
            "/payment/success",
            "/payment/failure",
            "/api/payments/cardlink/callback",
        ):
            result = self.request(route, "--post-data=InvId=private-marker")
            self.assertIn("200 OK", result.stderr)
            self.assertEqual("payment-return-stub", result.stdout)
        # BusyBox wget does not resolve fragment-only targets like a browser.
        for route, target in (
            ("/support", "/#help"),
            ("/support/", "/#help"),
            ("/setup/", "/#download"),
        ):
            result = self.request(route)
            self.assertIn("308 Permanent Redirect", result.stderr)
            self.assertIn("Location: " + target, result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
