"""Archive unsigned release comparison inputs; publish ciphertext only."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(os.environ['RUNNER_TEMP'])
identity = {'source_sha': os.environ['GITHUB_SHA'], 'run_id': os.environ['GITHUB_RUN_ID'],
            'run_attempt': os.environ['GITHUB_RUN_ATTEMPT'], 'signed': False,
            'delivery_candidate': False, 'backend': 'https://api.prettylisavpn.com', 'files': []}
output = root / 'private-release.enc'
with tempfile.TemporaryDirectory(prefix='private-release-', dir=root) as scratch:
    archive = Path(scratch) / 'release.zip'
    with ZipFile(archive, 'w', ZIP_DEFLATED) as bundle:
        phone = root / 'phone-release' if (root / 'phone-release').exists() else Path('app/build/outputs/apk/release')
        variants = [('baseline', root / 'release-baseline'), ('optimized', phone)]
        if os.environ.get('INCLUDE_ANDROID_TV') == 'true':
            variants.append(('tv', root / 'tv-release'))
        for variant, directory in variants:
            metadata = json.loads((directory / 'output-metadata.json').read_text())
            expected = 'com.prettylisavpn.tv' if variant == 'tv' else 'com.prettylisavpn.android'
            assert metadata['applicationId'] == expected
            if variant == 'tv':
                assert metadata['variantName'] == 'release'
            seen = set()
            for element in metadata['elements']:
                abi, = element['filters']
                assert abi['filterType'] == 'ABI'
                assert abi['value'] not in seen
                seen.add(abi['value'])
                apk = directory / element['outputFile']
                data = apk.read_bytes()
                name = f"{variant}/{abi['value']}.apk"
                bundle.writestr(name, data)
                identity['files'].append({'path': name, 'bytes': len(data),
                                          'sha256': hashlib.sha256(data).hexdigest(),
                                          'version': element['versionName'], 'code': element['versionCode']})
            assert seen == {'arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'}
        bundle.write(root / 'android-engine-source.tar.gz', 'managed-source.tar.gz')
        mapping = root / 'phone-mapping.txt'
        bundle.write(mapping if mapping.exists() else 'app/build/outputs/mapping/release/mapping.txt', 'mapping.txt')
        bundle.writestr('build-identity.json', json.dumps(identity, indent=2))
    subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes-256-cbc',
                    '-in', str(archive), '-out', str(output), '-outform', 'DER',
                    'private-artifact-recipient.pem'], check=True)
print('Private comparison archive encrypted; no signing credentials used.')
