import hashlib
import io
import json
import os
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import client_publication as publication


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.bundle = self.base / "bundle"
        self.bundle.mkdir()
        self.entry = {
            "version": "1.2.0",
            "source_sha": "a" * 40,
            "run_id": 200,
            "run_attempt": 1,
            "backend": publication.PRODUCTION,
            "url": "/dashboard/downloads/windows.exe",
            "bytes": 6,
            "sha256": hashlib.sha256(b"MZtest").hexdigest(),
            "sources_sha256": hashlib.sha256(b"sources").hexdigest(),
            "published_at": "2026-12-11T00:00:00+00:00",
        }
        (self.bundle / "windows.exe").write_bytes(b"MZtest")
        (self.bundle / "windows-sources.tar.gz").write_bytes(b"sources")
        self.write_bundle()

    def write_bundle(self):
        self.manifest = {
            "platform": "windows",
            "entry": self.entry,
            "files": publication.files_for("windows", self.entry),
        }
        (self.bundle / "publication.json").write_text(json.dumps(self.manifest))

    def archive(self, extra=None):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as z:
            for p in self.bundle.iterdir():
                z.writestr(p.name, p.read_bytes())
            if extra:
                z.writestr(*extra)
        payload = stream.getvalue()
        return io.BytesIO(payload), hashlib.sha256(payload).hexdigest()

    def root(self):
        root = self.base / "downloads"
        old = root / "snapshots" / "old"
        old.mkdir(parents=True)
        previous = dict(self.entry, run_id=100, sha256=hashlib.sha256(b"old").hexdigest())
        catalog = {
            "schema": 1,
            "clients": {
                "windows": previous,
                "ios": {"version": "0.6.2", "note": "keep unsigned"},
            },
        }
        (old / "index.json").write_text(json.dumps(catalog))
        (old / "windows.exe").write_bytes(b"old")
        (old / "windows-sources.tar.gz").write_bytes(b"old source")
        (old / "ios-unsigned.zip").write_bytes(b"ios")
        (root / "current").symlink_to("snapshots/old", target_is_directory=True)
        return root, old, catalog

    def test_all_files_and_companions_are_required(self):
        publication.load_bundle(self.bundle)
        (self.bundle / "windows-sources.tar.gz").write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError, "artifact_digest_mismatch"):
            publication.load_bundle(self.bundle)

    def test_testing_artifacts_cannot_enter_production(self):
        self.entry["backend"] = publication.TESTING
        self.write_bundle()
        with self.assertRaisesRegex(ValueError, "destination_channel_mismatch"):
            publication.load_bundle(self.bundle)

    def test_unexpected_companions_and_wrong_size_fail(self):
        self.manifest["files"]["extra"] = "b" * 64
        (self.bundle / "publication.json").write_text(json.dumps(self.manifest))
        with self.assertRaisesRegex(ValueError, "companion_set_mismatch"):
            publication.load_bundle(self.bundle)
        self.entry["bytes"] = 100
        self.write_bundle()
        with self.assertRaisesRegex(ValueError, "artifact_size_mismatch"):
            publication.load_bundle(self.bundle)

    def test_debug_android_is_rejected_even_with_production_backend(self):
        m = dict(self.manifest, platform="android")
        m["entry"] = dict(
            self.entry,
            url="/dashboard/downloads/android.apk",
            application_id="com.prettylisavpn.android.dev",
        )
        (self.bundle / "publication.json").write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError, "signed_android_release_required"):
            publication.load_bundle(self.bundle)

    def test_transfer_digest_is_checked_before_extracting(self):
        stream, _ = self.archive()
        with self.assertRaisesRegex(ValueError, "transfer_digest_mismatch"):
            publication.receive_archive(stream, "0" * 64, self.base / "incoming")

    def test_archive_path_traversal_duplicate_and_symlink_fail(self):
        for extra in [("../escape", b"bad"), ("publication.json", b"{}")]:
            stream, checksum = self.archive(extra)
            with self.assertRaises(ValueError):
                publication.receive_archive(stream, checksum, self.base / "incoming")
        self.assertFalse((self.base / "escape").exists())
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as z:
            for p in self.bundle.iterdir():
                item = zipfile.ZipInfo(p.name)
                item.external_attr = 0o120777 << 16 if p.name == "windows.exe" else 0o100600 << 16
                z.writestr(item, p.read_bytes())
        payload = stream.getvalue()
        with self.assertRaisesRegex(ValueError, "archive_symlink_forbidden"):
            publication.receive_archive(
                io.BytesIO(payload),
                hashlib.sha256(payload).hexdigest(),
                self.base / "incoming",
            )

    def test_repeated_verified_transfer_is_idempotent(self):
        stream, checksum = self.archive()
        path = publication.receive_archive(stream, checksum, self.base / "incoming")
        stream.seek(0)
        self.assertEqual(
            path, publication.receive_archive(stream, checksum, self.base / "incoming")
        )
        self.assertEqual(publication.load_bundle(path), self.manifest)

    def test_forced_ssh_command_rejects_shell_and_sftp(self):
        for command in (
            "sh",
            "internal-sftp",
            "client-publication activate ../../etc",
            "client-publication prepare " + "a" * 64 + "; id",
        ):
            with patch.dict(os.environ, {"SSH_ORIGINAL_COMMAND": command}):
                with self.assertRaisesRegex(ValueError, "unsupported_publication_command"):
                    publication.serve()

    @unittest.skipUnless(os.name == "posix", "Linux atomic publication")
    def test_atomic_publication_preserves_other_clients_and_old_snapshot(self):
        root, old, before = self.root()
        self.assertEqual(publication.activate(root, self.bundle), "published")
        after = json.loads((root / "current/index.json").read_text())
        self.assertEqual(after["clients"]["ios"], before["clients"]["ios"])
        self.assertEqual((root / "current/ios-unsigned.zip").read_bytes(), b"ios")
        self.assertEqual((old / "windows.exe").read_bytes(), b"old")
        first = (root / "current").readlink()
        self.assertEqual(publication.activate(root, self.bundle), "unchanged")
        self.assertEqual((root / "current").readlink(), first)
        publication.verify_local(root, self.manifest)

    @unittest.skipUnless(os.name == "posix", "Linux atomic publication")
    def test_replay_repairs_corrupt_current_binary(self):
        root, _, _ = self.root()
        publication.activate(root, self.bundle)
        (root / "current/windows.exe").write_bytes(b"corrupt")
        self.assertEqual(publication.activate(root, self.bundle), "published")
        publication.verify_local(root, self.manifest)

    @unittest.skipUnless(os.name == "posix", "Linux atomic publication")
    def test_older_and_conflicting_builds_cannot_replace_current(self):
        root, _, _ = self.root()
        publication.activate(root, self.bundle)
        pointer = (root / "current").readlink()
        self.entry["source_sha"] = "b" * 40
        self.write_bundle()
        with self.assertRaisesRegex(ValueError, "conflicting_immutable_publication"):
            publication.activate(root, self.bundle)
        self.entry["run_id"] = 199
        self.write_bundle()
        with self.assertRaisesRegex(ValueError, "publication_superseded"):
            publication.activate(root, self.bundle)
        self.assertEqual((root / "current").readlink(), pointer)

    @unittest.skipUnless(os.name == "posix", "Linux symlinks")
    def test_changed_timestamp_is_not_an_immutable_identity_conflict(self):
        root, _, _ = self.root()
        publication.activate(root, self.bundle)
        self.entry["published_at"] = "2026-12-12T00:00:00+00:00"
        self.write_bundle()
        self.assertEqual(publication.activate(root, self.bundle), "unchanged")

    def test_prepare_failure_on_b_never_activates_a(self):
        commands = []

        def remote(args, **kwargs):
            commands.append(args[-1])
            if len(commands) == 2:
                raise subprocess.CalledProcessError(1, args)
            return subprocess.CompletedProcess(
                args,
                0,
                stdout=json.dumps(
                    {
                        "helper_sha256": publication.digest(Path(publication.__file__)),
                        "artifact_sha256": self.entry["sha256"],
                    }
                ).encode(),
            )

        with patch.object(publication.subprocess, "run", side_effect=remote):
            with self.assertRaises(subprocess.CalledProcessError):
                publication.run_pair(self.bundle, self.base / "key", self.base / "hosts", {})
        self.assertEqual(len(commands), 2)
        self.assertTrue(all(" prepare " in c for c in commands))

    def test_activation_failure_on_b_is_not_reported_as_success(self):
        calls = []

        def remote(args, **kwargs):
            calls.append(args[-1])
            if len(calls) == 4:
                raise subprocess.CalledProcessError(1, args)
            return subprocess.CompletedProcess(
                args,
                0,
                stdout=json.dumps(
                    {
                        "helper_sha256": publication.digest(Path(publication.__file__)),
                        "artifact_sha256": self.entry["sha256"],
                    }
                ).encode(),
            )

        with (
            patch.object(publication.subprocess, "run", side_effect=remote),
            patch.object(publication, "verify_http") as verify,
        ):
            with self.assertRaises(subprocess.CalledProcessError):
                publication.run_pair(self.bundle, self.base / "key", self.base / "hosts", {})
            verify.assert_not_called()

    def test_http_receipt_checks_companions_and_authentication(self):
        def response(address, host, path, auth):
            if auth is None:
                return 401, b""
            if path.endswith("index.json"):
                return 200, json.dumps({"clients": {"windows": self.entry}}).encode()
            return 200, (self.bundle / path.rsplit("/", 1)[1]).read_bytes()

        with patch.object(publication, "https_get", side_effect=response):
            with self.assertRaisesRegex(ValueError, "public_download_mismatch"):
                publication.verify_http(
                    "72.56.83.148", self.manifest, {"username": "u", "password": "p"}
                )
            publication.verify_http(
                "72.56.83.148",
                self.manifest,
                {"username": "u", "password": "p"},
                "testing",
            )

        def corrupt(address, host, path, auth):
            if path.endswith("windows-sources.tar.gz"):
                return 200, b"wrong"
            return response(address, host, path, auth)

        with patch.object(publication, "https_get", side_effect=corrupt):
            with self.assertRaisesRegex(ValueError, "served_bytes_mismatch"):
                publication.verify_http(
                    "72.56.83.148",
                    self.manifest,
                    {"username": "u", "password": "p"},
                    "testing",
                )

    def test_wrong_catalog_and_anonymous_access_fail(self):
        with patch.object(publication, "https_get", return_value=(200, b'{"clients":{}}')):
            with self.assertRaisesRegex(ValueError, "served_identity_mismatch"):
                publication.verify_http(
                    "72.56.83.148", self.manifest, {"username": "u", "password": "p"}
                )
        with patch.object(publication, "https_get", return_value=(503, b"")):
            with self.assertRaisesRegex(ValueError, "catalog_http_failure"):
                publication.verify_http(
                    "72.56.83.148", self.manifest, {"username": "u", "password": "p"}
                )


class SignedReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "app-release.apk").write_bytes(b"apk")
        self.info = {
            "source_sha": "a" * 40,
            "run_id": 200,
            "run_attempt": 1,
            "backend": publication.PRODUCTION,
            "application_id": "com.prettylisavpn.android",
            "build_type": "release",
            "debuggable": False,
            "abi": "arm64-v8a",
            "apk_sha256": hashlib.sha256(b"apk").hexdigest(),
            "apk_bytes": 3,
            "version_name": "1.1.0",
            "version_code": 80,
        }
        (self.root / "release-identity.json").write_text(json.dumps(self.info))
        self.ci = {
            "head_sha": "a" * 40,
            "event": "push",
            "head_branch": "main",
            "status": "completed",
            "conclusion": "success",
            "run_attempt": 1,
        }

    def export(self):
        return publication.export_signed(self.root, self.root / "out", "a" * 40, 200, 1)

    def test_pr_failed_and_wrong_attempt_cannot_be_signed_publications(self):
        for change in (
            {"event": "pull_request"},
            {"conclusion": "failure"},
            {"run_attempt": 2},
            {"head_sha": "b" * 40},
        ):
            with patch.object(
                publication.subprocess,
                "check_output",
                return_value=json.dumps(dict(self.ci, **change)),
            ):
                with self.assertRaisesRegex(ValueError, "successful_original_main_build_required"):
                    self.export()
        self.assertFalse((self.root / "out").exists())

    def test_wrong_signer_cannot_be_published(self):
        with patch.object(
            publication.subprocess,
            "check_output",
            side_effect=[
                json.dumps(self.ci),
                "Signer #1 certificate SHA-256 digest: " + "b" * 64,
            ],
        ):
            with self.assertRaisesRegex(ValueError, "production_signer_mismatch"):
                self.export()

    def test_tv_only_accepts_a_complete_signed_set_for_the_same_package(self):
        self.info["application_id"] = "com.prettylisavpn.tv"
        (self.root / "release-identity.json").write_text(json.dumps(self.info))
        responses = [json.dumps(self.ci)]
        for abi, filename in publication.TV_FILES.items():
            (self.root / filename).write_bytes(b"apk")
            responses.extend(
                [
                    "Signer #1 certificate SHA-256 digest: " + publication.SIGNER,
                    "package: name='com.prettylisavpn.tv' versionCode='80' versionName='1.1.0'\n"
                    f"native-code: '{abi}'",
                ]
            )
        output = self.root / "out"
        with (
            patch.object(publication.subprocess, "check_output", side_effect=responses),
            patch.object(publication.importlib.util, "spec_from_file_location") as spec,
            patch.object(publication.importlib.util, "module_from_spec") as module,
        ):
            spec.return_value.loader.exec_module.return_value = None
            module.return_value.sources.return_value = {"android-tv-sources.tar.gz": b"sources"}
            bundle = publication.export_signed(self.root, output, "a" * 40, 200, 1, television=True)
        self.assertEqual(len(bundle["files"]), 5)
        entry = bundle["entry"]
        entry["universal"] = {
            "sha256": "c" * 64,
            "bytes": 42,
            "url": "/downloads/android-tv-universal.apk",
        }
        self.assertEqual(
            publication.files_for("android-tv", entry)[publication.TV_UNIVERSAL], "c" * 64
        )
        entry["universal"]["url"] = "/private"
        with self.assertRaisesRegex(ValueError, "invalid_universal"):
            publication.files_for("android-tv", entry)
        with self.assertRaisesRegex(ValueError, "artifact_digest_mismatch"):
            (output / "android-tv-x86.apk").write_bytes(b"bad")
            publication.load_bundle(output)
        del bundle["entry"]["variants"]["x86"]
        with self.assertRaisesRegex(ValueError, "invalid_tv_set"):
            publication.files_for("android-tv", bundle["entry"])

    def test_universal_requires_all_native_architectures(self):
        for native, valid in [("'x86'", False), ("'arm64-v8a' 'armeabi-v7a' 'x86_64' 'x86'", True)]:
            self.info["application_id"] = "com.prettylisavpn.tv"
            with patch.object(
                publication.subprocess,
                "check_output",
                side_effect=[
                    "Signer #1 certificate SHA-256 digest: " + publication.SIGNER,
                    "package: name='com.prettylisavpn.tv' versionCode='80' versionName='1.1.0'\n"
                    "native-code: " + native,
                ],
            ):
                if valid:
                    publication.verify_apk(self.root / "universal.apk", self.info, "universal")
                else:
                    with self.assertRaisesRegex(ValueError, "incomplete_universal"):
                        publication.verify_apk(self.root / "universal.apk", self.info, "universal")

    def test_signed_apk_hash_must_match_original_identity(self):
        (self.root / "app-release.apk").write_bytes(b"wrong")
        with patch.object(publication.subprocess, "check_output", return_value=json.dumps(self.ci)):
            with self.assertRaisesRegex(ValueError, "signed_apk_digest_mismatch"):
                self.export()

    def test_final_signed_manifest_must_be_release_and_arm64(self):
        good = (
            "package: name='com.prettylisavpn.android' "
            "versionCode='80' versionName='1.1.0'\nnative-code: 'arm64-v8a'"
        )
        signer = (
            "Signer #1 certificate SHA-256 digest: "
            "7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679"
        )
        for badging, error in (
            (good + "\napplication-debuggable", "debug_android"),
            (good.replace("arm64-v8a", "x86"), "standalone_arm64"),
            (good.replace("1.1.0", "1.0.4"), "apk_manifest_mismatch"),
        ):
            with patch.object(
                publication.subprocess,
                "check_output",
                side_effect=[json.dumps(self.ci), signer, badging],
            ):
                with self.assertRaisesRegex(ValueError, error):
                    self.export()
