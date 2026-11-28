from __future__ import annotations

import json
import ssl
import unittest
from unittest.mock import MagicMock, patch

from http_probe import OriginConnection, PrivateOriginConnection, content_valid, probe


class ProbeTests(unittest.TestCase):
    def test_private_transport_cannot_dial_public_plaintext(self) -> None:
        for address, port in [("185.166.196.153", 6379), ("10.77.29.1", 6379)]:
            with self.assertRaises(ValueError):
                PrivateOriginConnection("api.prettylisavpn.com", address, port)
        connection = PrivateOriginConnection("prettylisavpn.com", "10.77.29.2", 18093)
        with patch("http_probe.socket.create_connection") as create:
            connection.connect()
            create.assert_called_once_with(("10.77.29.2", 18093), timeout=3.0)

    def test_wireguard_probe_selects_separate_api_and_website_origins(self) -> None:
        for service, port, host in [
            ("api", 18092, "api.prettylisavpn.com"),
            ("website", 18093, "prettylisavpn.com"),
        ]:
            with patch("http_probe.PrivateOriginConnection") as factory:
                factory.return_value.request.side_effect = OSError("unavailable")
                result = probe("netcup", service, "wireguard")
                factory.assert_called_once_with(host, "10.77.29.2", port)
                self.assertFalse(result["content_ok"])

    def test_tcp_or_status_alone_cannot_prove_application_readiness(self) -> None:
        good = b'{"status":"ready","dependencies":{"postgresql":true,"valkey":true}}'
        self.assertTrue(content_valid("api", 200, good, "application/json"))
        for body in [b"OK", b"{}", good.replace(b"true", b"false", 1), b'{"status":"ready"}']:
            self.assertFalse(content_valid("api", 200, body, "application/json"))
        self.assertFalse(content_valid("api", 503, good, "application/json"))
        self.assertFalse(content_valid("api", 200, good, "text/html"))
        self.assertFalse(content_valid("website", 302, b"PrettyLisaVPN", "text/html"))
        self.assertTrue(
            content_valid(
                "website", 200, b"<title>PrettyLisaVPN</title>", "text/html; charset=utf-8"
            )
        )

    def test_tls_verification_keeps_the_public_identity_for_private_origin(self) -> None:
        connection = OriginConnection("api.prettylisavpn.com", "10.77.29.1")
        self.assertTrue(connection.tls_context.check_hostname)
        self.assertEqual(connection.tls_context.verify_mode, ssl.CERT_REQUIRED)
        raw = MagicMock()
        with (
            patch("http_probe.socket.create_connection", return_value=raw) as create,
            patch.object(connection.tls_context, "wrap_socket") as wrap,
        ):
            connection.connect()
        create.assert_called_once_with(("10.77.29.1", 443), timeout=3.0)
        wrap.assert_called_once_with(raw, server_hostname="api.prettylisavpn.com")

    def test_probe_emits_only_technical_fields_and_closes_connection(self) -> None:
        with patch("http_probe.OriginConnection") as factory:
            connection = factory.return_value
            response = connection.getresponse.return_value
            response.status = 200
            response.read.return_value = (
                b'{"status":"ready","dependencies":{"postgresql":true,"valkey":true}}'
            )
            response.getheader.return_value = "application/json"
            result = probe("netcup", "api")
            factory.assert_called_once_with("api.prettylisavpn.com", "10.77.29.2")
            self.assertEqual(connection.request.call_args.args[:2], ("GET", "/ready"))
            connection.close.assert_called_once()
        self.assertTrue(result["content_ok"])
        self.assertEqual(
            set(result),
            {"ts", "duration", "status", "content_ok", "ha_node", "ha_service", "ha_source"},
        )

    def test_transport_failure_stays_failure_without_secret_error_details(self) -> None:
        with patch("http_probe.OriginConnection") as factory:
            factory.return_value.request.side_effect = OSError("private-host-secret-marker")
            result = probe("timeweb", "website")
        self.assertFalse(result["content_ok"])
        self.assertIsNone(result["status"])
        self.assertNotIn("private-host-secret-marker", json.dumps(result))
        with self.assertRaises(ValueError):
            probe("unapproved-host", "api")


if __name__ == "__main__":
    unittest.main()
