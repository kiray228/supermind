#!/usr/bin/env bash
# Тест виджетов iPhone на симуляторе (CI): установить тестовую сборку SuperMind, дать ей создать данные
# (ios/scripts/widget-ui/seed.ts), затем UI-тест (WidgetUITests.swift) добавляет виджеты на экран «Домой»,
# нажимает их кнопки и открывает приложение. Снимки, журналы, видео и xcresult — в папке результатов.
# Использование: ios/scripts/widget-ui/run.sh путь/к/App.app папка-проекта-теста папка-результатов
set -uo pipefail
APP="$1"
PROJ="$2"
OUT="$(mkdir -p "$3" && cd "$3" && pwd)"
BUNDLE=app.twomind.mindmap
mkdir -p "$OUT/shots" "$OUT/logs"

echo "--- Симуляторы"
xcrun simctl list runtimes | tee "$OUT/logs/runtimes.txt"
LIST="$(xcrun simctl list devices available)"
# iOS 18, если есть (галерея виджетов привычнее), иначе самый новый iPhone Pro
UDID=""
for want in "${WUI_IOS:-18}" 26 ""; do
  BLOCK="$(awk -v w="-- iOS $want" -v any="${want:+no}" 'index($0,"-- ")==1{on=(any=="" || index($0,w)==1)} on' <<<"$LIST")"
  UDID="$(grep -E '^ +iPhone [0-9]+ Pro [(]' <<<"$BLOCK" | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' | tail -n 1 || true)"
  [ -n "$UDID" ] && break
done
[ -n "$UDID" ] || { echo "::error::Нет симулятора iPhone Pro"; exit 1; }
xcrun simctl list devices | grep "$UDID" | sed 's/^ */Симулятор: /'
xcrun simctl shutdown "$UDID" 2>/dev/null || true
xcrun simctl erase "$UDID"
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl ui "$UDID" appearance light 2>/dev/null || true
# часы и батарея как на рекламных снимках — чтобы снимки не отличались от запуска к запуску
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 2>/dev/null || true
sleep 20   # экран «Домой» дорисовывается после загрузки

echo "--- Установка"
xcrun simctl install "$UDID" "$APP"
xcrun simctl privacy "$UDID" grant all "$BUNDLE" 2>/dev/null || true
if command -v applesimutils >/dev/null; then
  applesimutils --byId "$UDID" --bundle "$BUNDLE" --setPermissions notifications=YES,microphone=YES,speech=YES || true
fi
GROUP="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" groups | awk -v g=group.app.twomind.mindmap '$1==g{print $2}')"
DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)"
echo "App Group: ${GROUP:-нет}"
echo "Данные: $DATA"
[ -n "$GROUP" ] || echo "::warning::У установленного приложения нет контейнера App Group — права не попали в подпись"
PLIST="$GROUP/Library/Preferences/group.app.twomind.mindmap.plist"

# журнал процессов приложения и расширения виджетов
xcrun simctl spawn "$UDID" log stream --level debug --style compact \
  --predicate 'process == "App" OR process == "SuperMindWidget" OR (process == "chronod" AND eventMessage CONTAINS[c] "supermind")' \
  >"$OUT/logs/device.log" 2>&1 &
LOGPID=$!

echo "--- Данные в приложении (seed.ts)"
seed_ok=0
for attempt in 1 2; do
  : >"$OUT/logs/seed-$attempt.log"
  xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE" >"$OUT/logs/seed-$attempt.log" 2>&1 &
  PID=$!
  for _ in $(seq 1 180); do
    if grep -q 'SMTEST {"kind":"seeded"' "$OUT/logs/seed-$attempt.log"; then seed_ok=1; break; fi
    if grep -q 'SMTEST {"kind":"fail"' "$OUT/logs/seed-$attempt.log"; then break; fi
    sleep 1
  done
  xcrun simctl io "$UDID" screenshot "$OUT/shots/00-seed-app.png" >/dev/null 2>&1 || true
  kill "$PID" 2>/dev/null || true
  grep -o 'SMTEST {.*}' "$OUT/logs/seed-$attempt.log" || true
  [ "$seed_ok" = 1 ] && break
done
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
[ "$seed_ok" = 1 ] || echo "::error::Приложение не создало данные (seed.ts)"
sleep 2
cp "$DATA/Documents/widget-report.json" "$OUT/report-seeded.json" 2>/dev/null || true
if [ -f "$PLIST" ]; then
  plutil -convert json -o "$OUT/group-after-seed.json" "$PLIST" 2>/dev/null || cp "$PLIST" "$OUT/"
  echo "Данные виджетов: $(plutil -extract widget-json raw -o - "$PLIST" 2>/dev/null | wc -c) байт"
else
  echo "::warning::Нет $PLIST — приложение не отдало данные виджетам"
fi

# изменения App Group по времени: очередь нажатий и данные виджетов
(
  last=""
  while true; do
    if [ -f "$PLIST" ]; then
      sum="$(md5 -q "$PLIST" 2>/dev/null)"
      if [ "$sum" != "$last" ]; then
        last="$sum"
        { echo "=== $(date +%H:%M:%S)"; echo "widget-pending: $(plutil -extract widget-pending raw -o - "$PLIST" 2>/dev/null)"
          for k in $(plutil -convert json -o - "$PLIST" 2>/dev/null | grep -oE '"widget-ui-[A-Za-z]+"' | tr -d '"'); do echo "$k: present"; done
          echo "widget-json tasks: $(plutil -extract widget-json raw -o - "$PLIST" 2>/dev/null | grep -oE '"t":"[^"]*","d":"[^"]*"' | tr '\n' ' ')"; } >>"$OUT/logs/group-timeline.txt"
      fi
    fi
    sleep 1
  done
) &
MONPID=$!

xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/run.mp4" >/dev/null 2>&1 &
VIDPID=$!

echo "--- UI-тест"
set +e
TEST_RUNNER_WUI_OUT="$OUT" TEST_RUNNER_WUI_GROUP="$GROUP" TEST_RUNNER_WUI_DATA="$DATA" \
xcodebuild test-without-building \
  -project "$PROJ/WidgetUI.xcodeproj" -scheme WidgetUITests \
  -destination "id=$UDID" -derivedDataPath "$PROJ/dd" \
  -resultBundlePath "$OUT/WidgetUI.xcresult" >"$OUT/logs/xcodebuild-test.log" 2>&1
CODE=$?
grep -E 'WUI |Test Case|error:|failed|passed' "$OUT/logs/xcodebuild-test.log" | tail -n 150

kill -INT "$VIDPID" 2>/dev/null || true
sleep 3
kill "$MONPID" "$LOGPID" 2>/dev/null || true
cp "$DATA/Documents/widget-report.json" "$OUT/report-final.json" 2>/dev/null || true
[ -f "$PLIST" ] && plutil -convert json -o "$OUT/group-final.json" "$PLIST" 2>/dev/null || true
xcrun simctl io "$UDID" screenshot "$OUT/shots/99-end.png" >/dev/null 2>&1 || true
# снимки из xcresult (на случай, если тест не смог писать в папку на Mac)
mkdir -p "$OUT/xcresult-attachments"
xcrun xcresulttool export attachments --path "$OUT/WidgetUI.xcresult" --output-path "$OUT/xcresult-attachments" >/dev/null 2>&1 || true
echo "Код теста: $CODE"
exit $CODE
