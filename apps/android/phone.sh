#!/bin/bash
# Runs the tests on the Android that is plugged in or emulated, and brings back
# what it looked like. The pictures also go in the log, to be looked at from there.
set -u
app=io.github.kikitobk.alvea
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
# The tests hold the widget as a home screen does.
adb shell appwidget grantbind --package $app --user 0
# A slow emulator says so in a window, over the widget, where the finger goes.
if [ -n "${CI:-}" ]; then
  adb shell settings put global hide_error_dialogs 1
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS
fi
adb logcat -c
adb shell am instrument -w -r "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
mkdir -p build/phone
ok=$(grep -c "^OK (" result.txt)

# The app as one installs it, made small by the build: it opens, and its page talks to it.
# (An emulator of before Android 11 has a browser that is too old for the page.)
if [ -f app/build/outputs/apk/release/app-release.apk ] && [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 30 ]; then
  adb pull "/sdcard/Android/data/$app/files/." build/phone || true
  adb uninstall $app
  adb install app/build/outputs/apk/release/app-release.apk
  adb shell monkey -p $app -c android.intent.category.LAUNCHER 1
  opened=0
  for _ in $(seq 20); do
    sleep 2
    adb shell uiautomator dump /sdcard/seen.xml > /dev/null 2>&1
    adb shell cat /sdcard/seen.xml | grep -q "Se connecter" && opened=1 && break
  done
  adb exec-out screencap -p > build/phone/installed.png
  [ $opened = 1 ] && echo "The installed app opens" || { echo "The installed app does not open"; ok=0; }
fi
[ -f build/phone/widget.jpg ] || adb pull "/sdcard/Android/data/$app/files/." build/phone || true
if [ -n "${CI:-}" ]; then
  for picture in build/phone/*.jpg build/phone/*.png; do
    [ -f "$picture" ] || continue
    echo "::group::$(basename "$picture")"
    base64 -w 0 "$picture"
    echo
    echo "::endgroup::"
  done
fi
if [ "$ok" = 0 ]; then
  adb logcat -d -t 400 AndroidRuntime:E alvea:V chromium:I AppWidgetServiceImpl:W ActivityTaskManager:W "*:E"
  exit 1
fi
