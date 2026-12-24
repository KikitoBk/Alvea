#!/bin/bash
# Runs the tests on the Android that is plugged in or emulated, and brings back
# what it looked like. The pictures also go in the log, small, to be looked at from there.
set -u
app=io.github.kikitobk.alvea
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c
adb shell am instrument -w -r "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
mkdir -p build/phone
adb pull "/sdcard/Android/data/$app/files/." build/phone || true
if [ -n "${CI:-}" ] && command -v convert > /dev/null; then
  for picture in build/phone/*.png; do
    [ -f "$picture" ] || continue
    echo "::group::$(basename "$picture")"
    convert "$picture" -resize 380x -quality 60 jpeg:- | base64 -w 0
    echo
    echo "::endgroup::"
  done
fi
if ! grep -q "^OK (" result.txt; then
  adb logcat -d -t 400 AndroidRuntime:E alvea:V chromium:I AppWidgetServiceImpl:W ActivityTaskManager:W "*:E"
  exit 1
fi
