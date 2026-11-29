"""A staged production configuration cannot run against synthetic or ambiguous data."""

import tempfile
import unittest
from pathlib import Path

from backup_scope import validate


class BackupScopeTests(unittest.TestCase):
    def test_configuration_and_exclusive_data_marker_must_agree(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for phase in ("rehearsal", "production"):
                with self.assertRaises(RuntimeError):
                    validate(root, phase)
            (root / "REHEARSAL_ONLY").touch()
            self.assertEqual(validate(root, "rehearsal"), "ha_rehearsal_app")
            with self.assertRaises(RuntimeError):
                validate(root, "production")
            (root / "PRODUCTION_DATA").touch()
            for phase in ("rehearsal", "production"):
                with self.assertRaises(RuntimeError):
                    validate(root, phase)
            (root / "REHEARSAL_ONLY").unlink()
            self.assertEqual(validate(root, "production"), "ha_production_app")
            with self.assertRaises(RuntimeError):
                validate(root, "rehearsal")
            with self.assertRaises(ValueError):
                validate(root, "other")
