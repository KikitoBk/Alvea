#!/bin/bash
# Runs the tests on the Android that is plugged in or emulated, and brings back
# what it looked like. The pictures also go in the log, to be looked at from there.
set -u
app=io.github.kikitobk.alvea
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
# The tests hold the widget as a home screen does.
adb shell appwidget grantbind --package $app --user 0
adb logcat -c
adb shell am instrument -w -r "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
mkdir -p build/phone
if grep -q "^OK (" result.txt; then for _ in 1 2 3 4 5 6 7 8; do adb shell am instrument -w -e class alvea.widget.OnPhoneTest#theWidgetLivesOnAHomeScreen "$app.test/androidx.test.runner.AndroidJUnitRunner" | tee again.txt; grep -q "^OK (" again.txt || { cp again.txt result.txt; break; }; done; fi
adb pull "/sdcard/Android/data/$app/files/." build/phone || true
if [ -n "${CI:-}" ]; then
  for picture in build/phone/*.jpg; do
    [ -f "$picture" ] || continue
    echo "::group::$(basename "$picture")"
    base64 -w 0 "$picture"
    echo
    echo "::endgroup::"
  done
fi
if ! grep -q "^OK (" result.txt; then
  adb logcat -d -t 400 AndroidRuntime:E alvea:V chromium:I AppWidgetServiceImpl:W ActivityTaskManager:W "*:E"
  exit 1
fi
