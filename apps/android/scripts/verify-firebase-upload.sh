#!/usr/bin/env bash
# Opt-in only, on the disposable CI emulator with the current optimized release.
set -euo pipefail
package=com.prettylisavpn.android
trap 'adb shell am force-stop "$package" >/dev/null; adb shell setprop debug.firebase.analytics.app .none.' EXIT
adb shell setprop debug.firebase.analytics.app "$package"
adb shell setprop log.tag.FA VERBOSE
adb shell setprop log.tag.FA-SVC VERBOSE
adb logcat -c
adb shell am start -W -n "$package/.MainActivity" >/dev/null
for attempt in $(seq 1 36); do
  # Never persist raw event payloads, identifiers, IPs or Android logs in artifacts.
  if adb logcat -d -s FA:V FA-SVC:V '*:S' | grep -Eq 'Successful upload.*(204|200)|Network upload successful.*(204|200)'; then
    printf 'Current release: Firebase Analytics debug upload accepted by Google (HTTP 2xx).\n' \
      | tee app/build/reports/release-runtime/firebase-upload.txt
    exit 0
  fi
  sleep 5
done
echo 'Firebase debug upload not confirmed within 180 seconds.' >&2
exit 1
