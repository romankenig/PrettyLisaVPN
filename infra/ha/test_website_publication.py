import hashlib
import io
import json
import os
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import website_publication as publication
from website_origin_bootstrap import bootstrap


class WebsitePublicationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.source = self.base / "source"
        self.source.mkdir()
        self.value = dict(
            component="public-website",
            version="1.0.16",
            source_sha="a" * 40,
            run_id="200",
            run_attempt="1",
        )
        self.write_identity()
        (self.source / "index.html").write_text("new website")
        (self.source / "assets").mkdir()
        (self.source / "assets/app.js").write_text("static code")

    def write_identity(self):
        (self.source / "build-identity.json").write_text(json.dumps(self.value))

    def archive(self, extra=None):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as z:
            for name in publication.files(self.source):
                z.write(self.source / name, name)
            if extra:
                z.writestr(*extra)
        payload = stream.getvalue()
        return io.BytesIO(payload), hashlib.sha256(payload).hexdigest()

    def test_exact_transfer_and_retry(self):
        stream, checksum = self.archive()
        destination = publication.receive(stream, checksum, self.base / "incoming")
        self.assertEqual(publication.files(destination), publication.files(self.source))
        stream.seek(0)
        self.assertEqual(publication.receive(stream, checksum, self.base / "incoming"), destination)

    def test_traversal_absolute_and_symlink_rejected(self):
        link = zipfile.ZipInfo("symlink")
        link.external_attr = 0o120777 << 16
        for name in (
            "../escape",
            "/absolute",
            "assets/../../escape",
            "a\\b",
            "a:b",
            "current/file",
            "releases/file",
            link,
        ):
            with self.subTest(name=name):
                stream, checksum = self.archive((name, "bad"))
                with self.assertRaises(ValueError):
                    publication.receive(stream, checksum, self.base / "incoming")
        self.assertFalse((self.base / "escape").exists())

    def test_digest_size_identity_and_corrupted_retry_rejected(self):
        stream, checksum = self.archive()
        with self.assertRaises(ValueError):
            publication.receive(stream, "0" * 64, self.base / "incoming")
        stream.seek(0)
        with patch.object(publication, "LIMIT", 5), self.assertRaises(ValueError):
            publication.receive(stream, checksum, self.base / "incoming")
        stream.seek(0)
        destination = publication.receive(stream, checksum, self.base / "incoming")
        (destination / "index.html").write_text("corrupt")
        stream.seek(0)
        with self.assertRaises(ValueError):
            publication.receive(stream, checksum, self.base / "incoming")
        self.value["component"] = "backend"
        self.write_identity()
        with self.assertRaises(ValueError):
            publication.identity(self.source)

    @unittest.skipUnless(os.name == "posix", "Linux atomic publication")
    def test_initial_import_exchange_retry_and_stale_release(self):
        root = self.base / "root"
        shutil.copytree(self.source, root / "current")
        (root / "current/index.html").write_text("previous website")
        publication.activate(root, self.source)
        self.assertTrue((root / "current").is_symlink())
        self.assertEqual((root / "index.html").read_text(), "new website")
        self.assertEqual((root / "current/index.html").read_text(), "new website")
        self.assertEqual(
            (root / "releases/imported-before-pair-publication/index.html").read_text(),
            "previous website",
        )
        publication.activate(root, self.source)
        (self.source / "index.html").write_text("same build altered")
        with self.assertRaises(ValueError):
            publication.activate(root, self.source)
        self.value["run_id"] = "199"
        self.write_identity()
        with self.assertRaises(ValueError):
            publication.activate(root, self.source)
        self.assertEqual((root / "current/index.html").read_text(), "new website")

    def test_pair_prepares_both_before_activation_and_verifies_both(self):
        receipt = json.dumps(
            dict(
                helper_sha256=publication.digest(Path(publication.__file__)),
                identity=self.value,
                files=publication.files(self.source),
            )
        ).encode()
        with (
            patch.object(publication.subprocess, "run") as run,
            patch.object(publication, "verify") as verify,
        ):
            run.return_value.stdout = receipt
            publication.pair(self.source, Path("key"), Path("known"))
            commands = [call.args[0][-1].split()[1] for call in run.call_args_list]
            self.assertEqual(commands, ["prepare", "prepare", "activate", "activate"])
            self.assertEqual(
                [call.args[0] for call in verify.call_args_list], list(publication.NODES)
            )

    @unittest.skipUnless(os.name == "posix", "Linux atomic origin aliases")
    def test_bootstrap_preserves_site_and_repeated_publication_updates_fixed_root(self):
        root = self.base / "origin"
        shutil.copytree(self.source, root)
        before = publication.files(root)
        bootstrap(root)
        bootstrap(root)
        for name, checksum in before.items():
            self.assertEqual(publication.digest(root / name), checksum)
        self.value["run_id"] = "201"
        self.write_identity()
        (self.source / "index.html").write_text("new release")
        publication.activate(root, self.source)
        self.assertEqual((root / "index.html").read_text(), "new release")
        self.assertEqual((root / "releases/imported-origin/index.html").read_text(), "new website")

    def test_bad_receiver_stops_before_activation(self):
        with patch.object(publication.subprocess, "run") as run:
            run.return_value.stdout = b"{}"
            with self.assertRaises(ValueError):
                publication.pair(self.source, Path("key"), Path("known"))
            self.assertEqual(run.call_count, 1)

    def test_http_checks_public_hashes_and_private_host_metadata(self):
        expected = {"_headers": "unused", "index.html": hashlib.sha256(b"page").hexdigest()}
        with (
            patch.object(publication.http.client, "HTTPSConnection") as connection,
            patch.object(publication.ssl, "create_default_context"),
            patch.object(publication.socket, "create_connection"),
        ):
            response = connection.return_value.getresponse.return_value
            response.read.return_value = b"page"
            response.configure_mock(status=404)
            publication.verify("72.56.83.148", {"_headers": "unused"})
            response.status = 200
            with self.assertRaises(ValueError):
                publication.verify("72.56.83.148", {"_headers": "unused"})
            publication.verify("72.56.83.148", {"index.html": expected["index.html"]})
            connection.return_value.request.assert_called_with(
                "GET", "/", headers={"Cache-Control": "no-cache"}
            )
            response.read.return_value = b"wrong page"
            with self.assertRaises(ValueError):
                publication.verify("72.56.83.148", {"index.html": expected["index.html"]})


if __name__ == "__main__":
    unittest.main()
