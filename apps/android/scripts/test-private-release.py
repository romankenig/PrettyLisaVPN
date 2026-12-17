"""Exercise encrypted artifact transport with disposable, non-product keys."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

PACKAGER = Path(__file__).with_name('package-private-release.py').resolve()

class PrivateArchiveTest(unittest.TestCase):
    def test_round_trip_and_missing_abi_rejection(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            run = root / 'runner'
            run.mkdir()
            baseline = run / 'release-baseline'
            optimized = root / 'app/build/outputs/apk/release'
            abis = ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']
            tv = run / 'tv-release'
            for directory in (baseline, optimized, tv):
                directory.mkdir(parents=True)
                elements = []
                for abi in abis:
                    (directory / (abi + '.apk')).write_bytes(('fixture-' + abi).encode())
                    elements.append({'filters': [{'filterType': 'ABI', 'value': abi}],
                                     'outputFile': abi + '.apk', 'versionName': '0.34.0', 'versionCode': 74})
                (directory / 'output-metadata.json').write_text(json.dumps({
                    'applicationId': 'com.prettylisavpn.tv' if directory == tv else 'com.prettylisavpn.android',
                    'variantName': 'release', 'elements': elements}))
            mapping = root / 'app/build/outputs/mapping/release/mapping.txt'
            mapping.parent.mkdir(parents=True)
            mapping.write_text('fixture mapping')
            (run / 'android-engine-source.tar.gz').write_bytes(b'fixture sources')
            subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                            '-subj', '/CN=Disposable Transport Test', '-days', '1',
                            '-keyout', 'test-key.pem', '-out', 'private-artifact-recipient.pem'],
                           cwd=root, check=True, capture_output=True)
            env = dict(os.environ, INCLUDE_ANDROID_TV='true', RUNNER_TEMP=str(run), GITHUB_SHA='a' * 40,
                       GITHUB_RUN_ID='1', GITHUB_RUN_ATTEMPT='1')
            subprocess.run([sys.executable, str(PACKAGER)], cwd=root, env=env, check=True)
            subprocess.run(['openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER',
                            '-in', str(run / 'private-release.enc'), '-inkey', 'test-key.pem',
                            '-recip', 'private-artifact-recipient.pem', '-out', 'decrypted.zip'],
                           cwd=root, check=True)
            with ZipFile(root / 'decrypted.zip') as archive:
                identity = json.loads(archive.read('build-identity.json'))
                self.assertEqual(len(identity['files']), 12)
                self.assertFalse(identity['delivery_candidate'])
                for item in identity['files']:
                    self.assertEqual(hashlib.sha256(archive.read(item['path'])).hexdigest(), item['sha256'])
            self.assertEqual(list(run.glob('private-release-*/release.zip')), [])
            tv_metadata = tv / 'output-metadata.json'
            original = tv_metadata.read_text()
            for field, invalid in [('applicationId', 'com.prettylisavpn.tv.dev'), ('variantName', 'debug')]:
                tv_metadata.write_text(json.dumps({**json.loads(original), field: invalid}))
                failed = subprocess.run([sys.executable, str(PACKAGER)], cwd=root, env=env, capture_output=True)
                self.assertNotEqual(failed.returncode, 0)
            tv_metadata.write_text(original)
            metadata = optimized / 'output-metadata.json'
            data = json.loads(metadata.read_text())
            data['elements'].pop()
            metadata.write_text(json.dumps(data))
            failed = subprocess.run([sys.executable, str(PACKAGER)], cwd=root, env=env, capture_output=True)
            self.assertNotEqual(failed.returncode, 0)

if __name__ == '__main__':
    unittest.main()
