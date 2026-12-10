#!/usr/bin/env bash
set -euo pipefail
cd "$GITHUB_WORKSPACE/apps/android"
scratch="$RUNNER_TEMP/release-runtime-check"
mkdir -p "$scratch"
cp app/build/outputs/apk/release/app-x86_64-release-unsigned.apk "$scratch/release.apk"
cp release-smoke/build/outputs/apk/debug/release-smoke-debug.apk "$scratch/check.apk"
# Disposable CI signing identity; permanent delivery key never leaves the owner computer.
keytool -genkeypair -keystore "$scratch/check.p12" -storetype PKCS12 -storepass verification-only \
  -keypass verification-only -alias check -keyalg RSA -keysize 2048 -validity 2 \
  -dname 'CN=PrettyLisaVPN disposable runtime verification' >/dev/null 2>&1
tools="$ANDROID_HOME/build-tools/35.0.0"
for apk in release check; do
  "$tools/apksigner" sign --ks "$scratch/check.p12" --ks-pass pass:verification-only "$scratch/$apk.apk"
  "$tools/apksigner" verify "$scratch/$apk.apk"
done
# The original unsigned release outputs remain untouched for encrypted transport/signing.
adb install --no-streaming "$scratch/release.apk"
adb install --no-streaming "$scratch/check.apk"
mkdir -p app/build/reports/release-runtime
adb shell am instrument -w -e class com.prettylisavpn.releasecheck.ReleaseRuntimeTest \
  com.prettylisavpn.releasecheck/androidx.test.runner.AndroidJUnitRunner \
  | tee app/build/reports/release-runtime/result.txt
grep -q 'OK (4 tests)' app/build/reports/release-runtime/result.txt
! grep -q 'FAILURES\|INSTRUMENTATION_FAILED\|Process crashed' app/build/reports/release-runtime/result.txt

if [[ "${VERIFY_FIREBASE_ANALYTICS:-false}" == true ]]; then
  bash scripts/verify-firebase-upload.sh
fi
