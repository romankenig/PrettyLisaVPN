#!/usr/bin/env bash
set -euo pipefail
adb install tv/app-x86-debug.apk
package=com.prettylisavpn.tv.dev
activity="$package/com.prettylisavpn.android.MainActivity"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
# Leanback launchers query MAIN activities then start the returned component explicitly.
# An implicit am start restricts resolution to CATEGORY_DEFAULT activities.
adb shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | tee /tmp/tv-launchers.txt
grep -F "$activity" /tmp/tv-launchers.txt
adb shell am start -W -n "$activity" -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER | tee /tmp/tv-start.txt
grep -F 'Status: ok' /tmp/tv-start.txt
sleep 7
adb shell input keyevent KEYCODE_DPAD_DOWN
adb shell input keyevent KEYCODE_DPAD_RIGHT
adb shell input keyevent KEYCODE_DPAD_DOWN
adb shell pidof "$package"
# Never archive a live authorization QR. Wait for the pairing window to close.
sleep 130
adb shell dumpsys activity activities | grep -E "ResumedActivity.*$package|topResumedActivity.*$package"
mkdir -p tv-review
adb exec-out screencap -p > tv-review/login.png
