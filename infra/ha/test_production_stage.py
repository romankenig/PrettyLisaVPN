"""Staging must preserve business identities while remaining outside the guard."""

import unittest

from production_stage import DATABASE, IMAGE, SERVICES, VERSION, compose, environment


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


if __name__ == "__main__":
    unittest.main()
