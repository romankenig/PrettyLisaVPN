"""Identify the TV APK set built in the same checkout as the managed sources."""

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

directory = Path(sys.argv[1])
output = json.loads((directory / "output-metadata.json").read_text())
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
assert sha == os.environ["GITHUB_SHA"]
assert (
    output["applicationId"] == "com.prettylisavpn.tv.dev"
    and output["variantName"] == "debug"
)
digests = {}
versions = set()
for element in output["elements"]:
    (cpu,) = element["filters"]
    abi = cpu["value"]
    assert cpu["filterType"] == "ABI" and abi not in digests
    assert element["outputFile"] == f"app-{abi}-debug.apk"
    versions.add((element["versionName"], element["versionCode"]))
    apk = directory / element["outputFile"]
    assert 0 < apk.stat().st_size <= 40_000_000
    digests[abi] = hashlib.sha256(apk.read_bytes()).hexdigest()
assert set(digests) == {"arm64-v8a", "armeabi-v7a", "x86", "x86_64"}
(version,) = versions
record = {
    "backend": "https://api.test.prettylisavpn.com",
    "platform": "ANDROID_TV",
    "source_sha": sha,
    "event": os.environ["GITHUB_EVENT_NAME"],
    "run_id": os.environ["GITHUB_RUN_ID"],
    "run_attempt": os.environ["GITHUB_RUN_ATTEMPT"],
    "build_type": output["variantName"],
    "application_id": output["applicationId"],
    "version_name": version[0],
    "version_code": version[1],
    "apk": "app-arm64-v8a-debug.apk",
    "apk_sha256": digests["arm64-v8a"],
    "apk_digests": digests,
}
(directory / "build-identity.json").write_text(json.dumps(record, indent=2) + "\n")
