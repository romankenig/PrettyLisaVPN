import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from tv_universal import ABIS, combine


class UniversalTest(unittest.TestCase):
    def test_only_accepts_matching_payloads_and_library_sets(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for abi in ABIS:
                with ZipFile(root / f"{abi}.apk", "w") as archive:
                    archive.writestr("AndroidManifest.xml", b"manifest")
                    archive.writestr("classes.dex", b"dex")
                    archive.writestr(f"lib/{abi}/libtest.so", abi.encode())
            combine(root, root / "all.apk")
            with ZipFile(root / "all.apk") as result:
                self.assertEqual(len(result.namelist()), 6)
                for abi in ABIS:
                    self.assertEqual(result.read(f"lib/{abi}/libtest.so"), abi.encode())
            with ZipFile(root / "x86.apk", "a") as archive:
                archive.writestr("extra.dex", b"other")
            with self.assertRaisesRegex(ValueError, "inconsistent_tv_payload"):
                combine(root, root / "different.apk")
            with ZipFile(root / "x86.apk", "a") as archive:
                archive.writestr("lib/x86/extra.so", b"extra")
            with self.assertRaisesRegex(ValueError, "inconsistent_tv_libraries"):
                combine(root, root / "extra.apk")
