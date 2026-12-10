import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from entry_tls import arguments, verify_certificate


@unittest.skipUnless(shutil.which("openssl"), "OpenSSL required")
class CertificateTests(unittest.TestCase):
    def create(self, directory, *, days=30):
        cert = directory / "api-a.prettylisavpn.com.crt"
        key = directory / "api-a.prettylisavpn.com.key"
        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-days",
                str(days),
                "-subj",
                "/CN=api-a.prettylisavpn.com",
                "-addext",
                "subjectAltName=DNS:api-a.prettylisavpn.com,DNS:prettylisavpn.com,DNS:www.prettylisavpn.com,DNS:api.prettylisavpn.com",
                "-keyout",
                str(key),
                "-out",
                str(cert),
            ],
            check=True,
            capture_output=True,
        )
        shutil.copyfile(cert, directory / "api-a.prettylisavpn.com.issuer.crt")
        return cert, key

    def test_self_signed_staging_cannot_be_accepted_for_production(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            self.create(directory)
            self.assertEqual(len(verify_certificate(directory, "timeweb", False)), 64)
            with self.assertRaises(ValueError):
                verify_certificate(directory, "timeweb", True)

    def test_expiring_and_mismatched_private_keys_are_rejected(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            self.create(directory, days=1)
            with self.assertRaises(ValueError):
                verify_certificate(directory, "timeweb", False)
            _, key = self.create(directory)
            previous = key.read_bytes()
            self.create(directory)
            key.write_bytes(previous)
            with self.assertRaisesRegex(ValueError, "certificate_key_mismatch"):
                verify_certificate(directory, "timeweb", False)

    def test_node_storage_and_issuer_remain_separate(self):
        stage = arguments(Path("/private"), "netcup", False)
        prod = arguments(Path("/private"), "netcup", True)
        self.assertIn("/private/staging", stage)
        self.assertIn("letsencrypt-staging", stage)
        self.assertIn("/private/production", prod)
        self.assertIn("letsencrypt", prod)
        self.assertIn("api-b.prettylisavpn.com", prod)
        self.assertNotIn("api-a.prettylisavpn.com", prod)


if __name__ == "__main__":
    unittest.main()
