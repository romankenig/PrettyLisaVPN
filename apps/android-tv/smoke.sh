#!/usr/bin/env bash
set -euo pipefail
package=com.prettylisavpn.tv.dev
activity="$package/com.prettylisavpn.android.MainActivity"

# The TV system image restarts adbd while finishing its first boot. Do not send
# input until the home surface has launched and package manager is responsive.
stable=0
for attempt in {1..90}; do
  if timeout 5 adb shell pm path android | tr -d '\r' | grep -q '^package:' &&
     [[ "$(timeout 5 adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then
    stable=$((stable+1))
    if (( stable >= 15 )); then break; fi
  else
    stable=0
  fi
  sleep 2
done
test "$stable" -ge 15
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell settings put secure screensaver_enabled 0
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME
adb install tv/app-x86_64-debug.apk
# Leanback launchers query MAIN activities then start the returned component explicitly.
adb shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | tee /tmp/tv-launchers.txt
grep -F "$activity" /tmp/tv-launchers.txt

# Only framework events for this app and stack frame names. No exception messages,
# network trace, intent extras, UI hierarchy or live authorization QR in artifacts.
diagnose() {
  set +e
  timeout 30 adb wait-for-device
  adb shell dumpsys activity activities | grep -E 'ResumedActivity|topResumedActivity' | grep -F "$package" | cut -c1-160
  adb logcat -d -b crash -v raw | grep -E '^[[:space:]]+at (com\.prettylisavpn\.|androidx\.)' | head -30
  adb logcat -d -b events -v brief | grep -E 'am_(kill|crash|proc_died|anr)' | grep -F "$package" | cut -d, -f1-3
}
trap 'status=$?; diagnose; exit "$status"' ERR
adb shell am start -W -n "$activity" -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER | tee /tmp/tv-start.txt
grep -F 'Status: ok' /tmp/tv-start.txt
timeout 60 adb wait-for-device
pid=$(adb shell pidof "$package" | tr -d '\r')
test -n "$pid"
sleep 7
for key in DOWN RIGHT DOWN; do
  echo "Testing DPAD $key"
  timeout 60 adb wait-for-device
  test "$(adb shell pidof "$package" | tr -d '\r')" = "$pid"
  adb shell input keyevent "KEYCODE_DPAD_$key"
  sleep 1
done
# Never archive a live authorization QR. Wait for the pairing window to close.
sleep 130
timeout 60 adb wait-for-device
test "$(adb shell pidof "$package" | tr -d '\r')" = "$pid"
adb shell dumpsys activity activities | grep -E "ResumedActivity.*$package|topResumedActivity.*$package"
mkdir -p tv-review
adb exec-out screencap -p > tv-review/login.png
