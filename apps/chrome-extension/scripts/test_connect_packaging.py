"""Registration payload contract: exact official identities and fixed OS paths."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "connect", Path(__file__).with_name("build-connect.py")
)
CONNECT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CONNECT)


class ConnectPackagingTests(unittest.TestCase):
    def test_exact_official_origins_and_shared_alias_on_both_unix_platforms(self):
        origins = CONNECT.origins()
        self.assertEqual(len(origins), 3)
        self.assertEqual(len(set(origins)), 3)
        self.assertIn("chrome-extension://amejodlldbgjokgmhabbecdmmmhnjchm/", origins)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            binary = root / "fixture"
            binary.write_bytes(b"not-an-executable")
            for platform in ("linux", "darwin"):
                stage = root / platform
                destination = CONNECT.stage_unix(stage, platform, binary, "1.2.0")
                self.assertTrue(destination.is_relative_to(stage))
                canonical = json.loads((destination / "native-host.json").read_text())
                self.assertTrue(canonical["path"].startswith("/"))
                self.assertEqual(canonical["allowed_origins"], origins)
                manifests = list(stage.rglob("com.prettylisavpn.*.json"))
                self.assertEqual(len(manifests), 6)
                for path in manifests:
                    config = json.loads(path.read_text())
                    self.assertEqual(path.stem, config["name"])
                    self.assertEqual(config["path"], canonical["path"])
                    self.assertEqual(config["allowed_origins"], origins)
                # Identity belongs to the browser user, never to root/the installer.
                self.assertFalse(list(stage.rglob("installation-id")))


if __name__ == "__main__":
    unittest.main()
