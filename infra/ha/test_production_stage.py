"""Staging must preserve business identities while remaining outside the guard."""

import unittest

from production_stage import DATABASE, IMAGE, SERVICES, VERSION, compose, environment
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware


class ProductionStageTests(unittest.TestCase):
    def source(self):
        return {
            "APPLICATION_VERSION": VERSION,
            "ENVIRONMENT": "production",
            "EMAIL_SMTP_HOST": "smtp.timeweb.ru",
            "EMAIL_SMTP_PORT": "465",
            "OTP_HMAC_SECRET": "existing-$identity",
            "DEMO_IDENTITY_SECRET": "stable-demo",
            "PLATEGA_SECRET": "existing-provider",
            "BILLING_PROVIDER": "platega",
        }

    def test_preserves_business_secrets_and_changes_only_data_and_mail_transport(self):
        source = self.source()
        result = environment(source, "a" * 64, "b" * 64)
        for key in [
            "OTP_HMAC_SECRET",
            "DEMO_IDENTITY_SECRET",
            "PLATEGA_SECRET",
            "BILLING_PROVIDER",
        ]:
            self.assertEqual(result[key], source[key])
        self.assertEqual(result["EMAIL_SMTP_HOST"], "smtp.timeweb.ru")
        self.assertEqual(result["EMAIL_SMTP_PORT"], "1465")
        self.assertTrue(result["POSTGRES_URL"].endswith("/" + DATABASE))
        self.assertEqual(source["EMAIL_SMTP_PORT"], "465")

    def test_unaccepted_image_identity_or_mail_destination_cannot_be_staged(self):
        for key, value in [
            ("APPLICATION_VERSION", "1.3.0"),
            ("ENVIRONMENT", "test"),
            ("EMAIL_SMTP_HOST", "unknown.example"),
        ]:
            with self.assertRaises(ValueError):
                environment({**self.source(), key: value}, "a" * 64, "b" * 64)

    def test_no_automatic_start_no_public_bind_and_only_fleet_gets_node_credentials(self):
        value = compose({name: environment(self.source(), "a" * 64, "b" * 64) for name in SERVICES})
        self.assertNotEqual(value["name"], "prettylisavpn-ha-app")
        for name, service in value["services"].items():
            self.assertEqual(service["profiles"], ["awaiting-verified-cutover"])
            self.assertEqual(service["restart"], "no")
            self.assertEqual(service["image"], IMAGE)
            self.assertEqual(service["extra_hosts"], {"smtp.timeweb.ru": "127.0.0.1"})
            self.assertNotIn("ports", service)
            self.assertEqual("volumes" in service, name == "fleet-worker")
        self.assertIn("127.0.0.1", value["services"]["backend"]["command"])

    def test_refuses_partial_bundle(self):
        with self.assertRaises(ValueError):
            compose({"backend": self.source()})


class ForwardedClientTests(unittest.IsolatedAsyncioTestCase):
    async def observed(self, peer, forwarded):
        result = []

        async def application(scope, receive, send):
            result.append(scope["client"][0])

        settings = environment(ProductionStageTests().source(), "a" * 64, "b" * 64)
        scope = {
            "type": "http",
            "scheme": "http",
            "client": (peer, 12345),
            "headers": [(b"x-forwarded-for", forwarded.encode())],
        }
        middleware = ProxyHeadersMiddleware(
            application, trusted_hosts=settings["FORWARDED_ALLOW_IPS"]
        )
        await middleware(scope, None, None)
        return result[0]

    async def test_vpn_egress_survives_private_proxy_chains(self):
        for forwarded in (
            "198.51.100.7, 10.77.29.3",
            "198.51.100.7, 10.77.29.1, 10.77.29.3",
            "198.51.100.7, 10.77.29.2, 10.77.29.3",
        ):
            self.assertEqual(await self.observed("127.0.0.1", forwarded), "198.51.100.7")

    async def test_retired_front_cannot_supply_a_forwarded_client(self):
        self.assertEqual(
            await self.observed("127.0.0.1", "198.51.100.7, 95.140.152.42, 10.77.29.3"),
            "95.140.152.42",
        )

    async def test_untrusted_peer_cannot_replace_its_address(self):
        self.assertEqual(await self.observed("198.51.100.8", "198.51.100.7"), "198.51.100.8")

    async def test_untrusted_intermediate_stops_forwarded_chain_traversal(self):
        self.assertEqual(
            await self.observed("127.0.0.1", "198.51.100.7, 198.51.100.8, 10.77.29.3"),
            "198.51.100.8",
        )


if __name__ == "__main__":
    unittest.main()
