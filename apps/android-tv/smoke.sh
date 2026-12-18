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
# Use the Android TV 720p profile on software-rendered CI runners.
adb shell wm size 1280x720
adb shell wm density 213
adb shell wm dismiss-keyguard
adb shell settings put secure screensaver_enabled 0
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME
adb install tv/app-x86_64-debug.apk
adb shell cmd package compile -m speed -f "$package"
# Leanback launchers query MAIN activities then start the returned component explicitly.
adb shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | tee /tmp/tv-launchers.txt
grep -F "$activity" /tmp/tv-launchers.txt

# Only framework events for this app and stack frame names. No exception messages,
# network trace, intent extras, UI hierarchy or live authorization QR in artifacts.
diagnose() {
  set +e
  timeout 30 adb wait-for-device
  adb shell dumpsys activity activities | grep -E 'ResumedActivity|topResumedActivity' | grep -F "$package" | cut -c1-160
  adb shell dumpsys window windows | grep -E 'mCurrentFocus|mFocusedApp' | cut -c1-160
  adb logcat -d -b system -v raw | grep -oE 'Input dispatching timed out|no focused window|FocusEvent|KeyEvent|Broadcast of Intent' | sort | uniq -c
  adb shell dumpsys dropbox --print data_app_anr | awk '
    /^Cmd line:/ {app=($3=="com.prettylisavpn.tv.dev")}
    /^"main"/ {trace=app; n=0}
    /^$/ {trace=0}
    trace && /^  at [a-zA-Z0-9_$.]+\(/ && n++<30 {print substr($2,1,160)}'
  adb logcat -d -b crash -v raw | grep -E '^[[:space:]]+at (com\.prettylisavpn\.|androidx\.)' | head -30
  adb logcat -d -b events -v brief | grep -E 'am_(kill|crash|proc_died|anr)' | grep -F "$package" | cut -d, -f1-3
}
trap 'status=$?; diagnose; exit "$status"' ERR
adb shell am start -W -n "$activity" -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER | tee /tmp/tv-start.txt
grep -F 'Status: ok' /tmp/tv-start.txt
timeout 60 adb wait-for-device
pid=$(adb shell pidof "$package" | tr -d '\r')
test -n "$pid"
# am start -W can return before the first focusable window is ready.
focused() {
  adb shell dumpsys window | grep -F 'mCurrentFocus=' | grep -F "$activity" >/dev/null
}
for attempt in {1..60}; do
  test "$(adb shell pidof "$package" | tr -d '\r')" = "$pid"
  if focused; then break; fi
  sleep 1
done
focused
sleep 7
# Capture before DPAD opens the keyboard. Keep the image private until this
# particular challenge has expired, even though the screen now rotates codes.
umask 077
capture=$(mktemp)
trap 'rm -f "$capture"' EXIT
adb exec-out screencap -p > "$capture"
for key in DOWN RIGHT DOWN; do
  echo "Testing DPAD $key"
  timeout 60 adb wait-for-device
  test "$(adb shell pidof "$package" | tr -d '\r')" = "$pid"
  focused
  adb shell input keyevent "KEYCODE_DPAD_$key"
  sleep 2
done
# The server expires each captured grant after 120 seconds.
sleep 130
timeout 60 adb wait-for-device
test "$(adb shell pidof "$package" | tr -d '\r')" = "$pid"
adb shell dumpsys activity activities | grep -E "ResumedActivity.*$package|topResumedActivity.*$package"
mkdir -p tv-review
cp "$capture" tv-review/login.png

# Same test-only API fixtures and checkout assertions as on phones, in the TV APK.
adb install -t tv-test/app-debug-androidTest.apk
adb shell am instrument -w -r -e class 'com.prettylisavpn.android.AccountScreensTest#packageSelectionDoesNotLaunchCheckout' \
  "$package.test/com.prettylisavpn.android.AcceptanceRunner" | tee /tmp/tv-packages.txt
grep -F 'OK (1 test)' /tmp/tv-packages.txt
adb pull "/sdcard/Android/data/$package/files/acceptance/account-api/tv-settings.png" tv-review/
for currency in rub usd; do
  adb pull "/sdcard/Android/data/$package/files/acceptance/account-api/packages-$currency.png" tv-review/
done
