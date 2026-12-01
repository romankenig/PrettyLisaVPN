"""Real Compose regression for the stale standby environment (isolated CI project)."""

import json
import os
import subprocess
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from node_guard import Runtime

IMAGE = "python:3.13-slim@sha256:9d2e5553305c7c7b0097999bb17187c69b921ccd6bc9d40e4bb5ebe652c00285"


@unittest.skipUnless(os.getenv("HA_GUARD_DOCKER_TEST") == "1", "isolated Docker runner required")
class ComposeReconciliationTests(unittest.TestCase):
    def test_stopped_and_running_old_environments_are_recreated_before_readiness(self):
        project = "plv-guard-test-" + uuid.uuid4().hex[:12]
        subprocess.run(["docker", "pull", IMAGE], check=True, capture_output=True)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            app = root / "app"
            app.mkdir()
            (app / "ARMED").touch()
            path = app / "compose.yaml"
            compose = ["docker", "compose", "-f", str(path)]

            def execute(args):
                return subprocess.run(
                    args, check=True, capture_output=True, text=True
                ).stdout.strip()

            def configure(trusted):
                path.write_text(
                    json.dumps(
                        {
                            "name": project,
                            "services": {
                                "backend": {
                                    "image": IMAGE,
                                    "command": ["python", "-c", "import time; time.sleep(300)"],
                                    "environment": {
                                        "FORWARDED_ALLOW_IPS": trusted,
                                        "APPLICATION_VERSION": "1.2.0",
                                    },
                                    "healthcheck": {
                                        "test": ["CMD", "python", "-c", "pass"],
                                        "interval": "1s",
                                    },
                                }
                            },
                        }
                    )
                )

            try:
                runtime = Runtime("unused", "10.77.29.1")
                with (
                    patch("node_guard.ROOT", root),
                    patch("node_guard.PROJECT", project),
                    patch("node_guard.primary", return_value=True),
                ):
                    for stopped in [True, False]:
                        with self.subTest(stopped=stopped):
                            configure("127.0.0.1")
                            execute([*compose, "up", "-d", "--pull", "never"])
                            old_id = execute([*compose, "ps", "-aq", "backend"])
                            if stopped:
                                execute([*compose, "stop"])
                            configure("127.0.0.1,10.77.29.3")
                            self.assertEqual(runtime.application_state(), (set(), set()))
                            deadline = time.monotonic() + 45
                            while not runtime.start_application():
                                self.assertLess(
                                    time.monotonic(), deadline, "reconciled backend never ready"
                                )
                                time.sleep(1)
                            new_id = execute([*compose, "ps", "-aq", "backend"])
                            self.assertNotEqual(old_id, new_id)
                            actual = json.loads(execute(["docker", "inspect", new_id]))[0]
                            env = dict(item.split("=", 1) for item in actual["Config"]["Env"])
                            self.assertEqual(env["FORWARDED_ALLOW_IPS"], "127.0.0.1,10.77.29.3")
                            self.assertEqual(env["APPLICATION_VERSION"], "1.2.0")
                            self.assertTrue(runtime.start_application())
                            self.assertEqual(new_id, execute([*compose, "ps", "-aq", "backend"]))
            finally:
                execute([*compose, "down", "--volumes", "--remove-orphans"])


if __name__ == "__main__":
    unittest.main()
