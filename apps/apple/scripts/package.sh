#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
out="$root/apps/apple/artifacts"
mkdir -p "$out/source"
git -C "$root" archive HEAD apps/apple engines/managed apps/chrome-extension | tar -x -C "$out/source"
if [[ -f "$root/apps/apple/Config/Local.xcconfig" ]]; then
  cp "$root/apps/apple/Config/Local.xcconfig" "$out/source/apps/apple/Config/Local.xcconfig"
fi
cp -R "$root/engines/managed/patched" "$out/source/engines/managed/patched"
cd "$root/engines/managed"
go mod vendor -o "$out/source/engines/managed/vendor"
go install github.com/google/go-licenses/v2@v2.0.1
go-licenses check ./cmd/pl-apple --allowed_licenses=MIT,MPL-2.0,Apache-2.0,BSD-2-Clause,BSD-3-Clause,ISC
go-licenses save ./cmd/pl-apple --save_path="$out/licenses"
cd "$root/apps/chrome-extension/native"
go mod vendor -o "$out/source/apps/chrome-extension/native/vendor"
go-licenses check . --allowed_licenses=MIT,MPL-2.0,Apache-2.0,BSD-2-Clause,BSD-3-Clause,ISC
go-licenses save . --save_path="$out/licenses/connect"
tar -czf "$out/corresponding-source-and-licenses.tar.gz" -C "$out" source licenses
cd "$root/apps/apple"
python3 scripts/check-release-size.py
# Preserve Xcode's Simulator signing/entitlement representation. Re-signing the
# binary here as a host application can make CoreSimulator reject its launch.
codesign --verify --strict DerivedData/Build/Products/Debug-iphonesimulator/PrettyLisaVPN.app
ditto -c -k --sequesterRsrc --keepParent DerivedData/Build/Products/Debug-iphonesimulator/PrettyLisaVPN.app "$out/PrettyLisaVPN-iOS-Simulator.zip"
ditto -c -k --sequesterRsrc --keepParent DerivedData/Build/Products/Debug/PrettyLisaVPN.app "$out/PrettyLisaVPN-macOS-UI-ad-hoc.zip"
ditto -c -k --sequesterRsrc --keepParent DerivedData/Build/Products/Release/PrettyLisaVPN.app "$out/PrettyLisaVPN-macOS-release-unsigned.zip"
ditto -c -k --sequesterRsrc --keepParent DerivedData/Build/Products/Release-iphoneos/PrettyLisaVPN.app "$out/PrettyLisaVPN-iOS-device-unsigned.zip"
python3 - <<'PY'
import json, os, plistlib, subprocess
from pathlib import Path
def version(folder):
    return plistlib.loads(Path(folder).read_bytes())['CFBundleShortVersionString']
identity = {'source_sha': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
            'run': os.environ.get('GITHUB_RUN_ID'), 'attempt': os.environ.get('GITHUB_RUN_ATTEMPT'),
            'ios_version': version('DerivedData/Build/Products/Release-iphoneos/PrettyLisaVPN.app/Info.plist'),
            'macos_version': version('DerivedData/Build/Products/Release/PrettyLisaVPN.app/Contents/Info.plist'),
            'backend': plistlib.loads(Path('DerivedData/Build/Products/Release-iphoneos/PrettyLisaVPN.app/Info.plist').read_bytes())['APIBaseURL'],
            'real_vpn_verified': False,
            'signing': 'unsigned/ad-hoc; no Apple team or provisioning profiles'}
Path('artifacts/build-identity.json').write_text(json.dumps(identity, indent=2) + '\n')
PY
# Installing the full Mac package also registers the shared Chrome component.
# No sandbox entitlement is weakened and the app never writes outside its sandbox.
connect_backend=$(python3 -c 'import json; print(json.load(open("artifacts/build-identity.json"))["backend"])')
python3 ../chrome-extension/scripts/build-connect.py --platform darwin --backend "$connect_backend" \
  --app DerivedData/Build/Products/Release/PrettyLisaVPN.app --output "$out/connect"
cp "$out/connect/PrettyLisaVPN-macOS-with-Connect-unsigned.pkg" "$out/"
# Keep the established archive/app contract and include the full installer for testers.
cd "$out"
zip -q PrettyLisaVPN-macOS-release-unsigned.zip PrettyLisaVPN-macOS-with-Connect-unsigned.pkg
