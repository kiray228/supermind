#!/usr/bin/env bash
# Виджеты iPhone без Xcode-превью (нужен Mac с Xcode):
# 1) проверки чистой логики (WidgetCore.swift) — обычная программа для Mac;
# 2) картинки: те же исходники виджетов с -D WIDGET_PREVIEW и маленький хост собираются в приложение для симулятора,
#    оно рисует виды через ImageRenderer и сохраняет PNG @3x.
# Ошибка сборки, проверки или рисования завершает скрипт с кодом ≠ 0; пустая картинка — тоже ошибка.
# Если не прошли проверки логики, картинки всё равно рисуются: за один запуск видно всё сразу.
# Использование: ios/scripts/widget-previews.sh [папка-результатов]   (только проверки: CHECKS_ONLY=1)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/widget-previews}"
SRC="$ROOT/ios/App"
HERE="$ROOT/ios/scripts/widget-previews"
BUNDLE=app.twomind.mindmap.widgetpreviews
MIN_SHOTS=100
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fail() { echo "::error::$1"; exit 1; }

echo "--- Проверки логики виджетов"
CHECKS=ok
if xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -module-name WidgetChecks \
  "$SRC/SuperMindWidget/WidgetCore.swift" "$SRC/Shared/LangMore.swift" "$SRC/Shared/LangMoreTable.swift" "$HERE/Checks.swift" -o "$WORK/checks"; then
  "$WORK/checks" || CHECKS=failed
else
  CHECKS=failed
fi
if [ -n "${CHECKS_ONLY:-}" ]; then
  if [ "$CHECKS" = ok ]; then exit 0; fi
  fail "Проверки логики виджетов не прошли"
fi
mkdir -p "$OUT"
rm -f "$OUT"/*.png

echo "--- Сборка хоста для симулятора"
APP="$WORK/WidgetPreviews.app"
mkdir -p "$APP"
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -module-name WidgetPreviews \
  -D WIDGET_PREVIEW -target "$(uname -m)-apple-ios17.0-simulator" \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
  "$SRC"/SuperMindWidget/*.swift "$SRC"/Shared/*.swift "$HERE/Host.swift" \
  -o "$APP/WidgetPreviews"
cat > "$APP/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>$BUNDLE</string>
  <key>CFBundleExecutable</key><string>WidgetPreviews</string>
  <key>CFBundleName</key><string>WidgetPreviews</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleSupportedPlatforms</key><array><string>iPhoneSimulator</string></array>
  <key>LSRequiresIPhoneOS</key><true/>
  <key>UIApplicationSceneManifest</key>
  <dict>
    <key>UIApplicationSupportsMultipleScenes</key><false/>
    <key>UISceneConfigurations</key><dict/>
  </dict>
  <key>MinimumOSVersion</key><string>17.0</string>
  <key>UIDeviceFamily</key><array><integer>1</integer></array>
  <key>UILaunchScreen</key><dict/>
</dict>
</plist>
EOF
plutil -lint "$APP/Info.plist"
codesign --force --sign - "$APP"

echo "--- Симулятор"
# без head и grep -m1: с pipefail они обрывают simctl и роняют скрипт
LIST="$(xcrun simctl list devices available)"
# шаблон отдельно: в bash 3.2 (macOS) лишняя скобка внутри $(…) опасна
PRO='^ +iPhone.* Pro [(]'
PHONES="$(grep -E "$PRO" <<<"$LIST" || grep -E '^ +iPhone' <<<"$LIST" || true)"
UDID="$(grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' <<<"$PHONES" | sed -n 1p || true)"
[ -n "$UDID" ] || fail "Нет ни одного симулятора iPhone"
echo "Симулятор: $UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"
# сразу после загрузки симулятор иногда не запускает приложение с первого раза
STARTED=""
for attempt in 1 2 3; do
  if STARTED="$(xcrun simctl launch "$UDID" "$BUNDLE")"; then break; fi
  STARTED=""
  echo "Хост не запустился (попытка $attempt)"
  sleep 5
done
[ -n "$STARTED" ] || fail "Хост не запускается в симуляторе"
echo "$STARTED"
# «пакет: номер процесса»; процесс симулятора виден и самому Mac
HOST_PID="$(grep -oE '[0-9]+$' <<<"$STARTED" | sed -n 1p || true)"
DOCS="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Documents"

# то, что успело нарисоваться, сохраняется и при ошибке — видно, на чём остановилось
save_shots() { find "$DOCS" -maxdepth 1 -name '*.png' -exec cp {} "$OUT/" \; || true; }
ready() { [ -f "$DOCS/_done.txt" ] || [ -f "$DOCS/_error.txt" ]; }
broken() {
  save_shots
  xcrun simctl spawn "$UDID" log show --last 11m --style compact --predicate 'process == "WidgetPreviews"' 2>/dev/null | tail -n 60 || true
  # отчёт о сбое появляется не сразу
  sleep 5
  find "$HOME/Library/Logs/DiagnosticReports" -name 'WidgetPreviews*' -mmin -15 -exec cp {} "$OUT/" \; 2>/dev/null || true
  for report in "$OUT"/WidgetPreviews*; do
    if [ -f "$report" ]; then head -c 6000 "$report"; echo; fi
  done
  fail "$1"
}

deadline=$((SECONDS + 600))
while ! ready; do
  if [ -n "$HOST_PID" ] && ! kill -0 "$HOST_PID" 2>/dev/null; then
    sleep 1
    if ready; then break; fi
    broken "Хост упал (процесс $HOST_PID завершился)"
  fi
  if ((SECONDS > deadline)); then broken "Картинки не готовы за 10 минут (хост завис)"; fi
  sleep 1
done

save_shots
if [ -f "$DOCS/_error.txt" ]; then
  cat "$DOCS/_error.txt"
  echo
  fail "Не все картинки в порядке — список выше"
fi

WANT="$(cat "$DOCS/_done.txt")"
GOT="$(find "$OUT" -maxdepth 1 -name '*.png' -size +1k | wc -l | tr -d ' ')"
[ "$GOT" = "$WANT" ] || fail "Картинок $GOT, а нарисовано $WANT"
[ "$GOT" -ge "$MIN_SHOTS" ] || fail "Картинок слишком мало: $GOT (нужно не меньше $MIN_SHOTS)"
xcrun simctl uninstall "$UDID" "$BUNDLE" 2>/dev/null || true
[ "$CHECKS" = ok ] || fail "Картинки готовы ($GOT), но проверки логики виджетов не прошли — смотрите начало журнала"
echo "Готово: $GOT картинок в $OUT"
