#!/usr/bin/env bash
set -euo pipefail
adb install tv/app-x86-debug.apk
package=com.prettylisavpn.tv.dev
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | grep 'Status: ok'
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
