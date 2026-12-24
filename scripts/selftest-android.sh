#!/usr/bin/env bash
# Самопроверка на эмуляторе Android (CI): то же, что scripts/selftest-ios.sh, но через adb.
# Использование: scripts/selftest-android.sh путь/к/app-debug.apk [папка-результатов]
set -uo pipefail
APK="$1"
OUT="${2:-selftest-out}"
BUNDLE=app.twomind.mindmap
mkdir -p "$OUT/shots"

adb wait-for-device
adb install -r "$APK"
# разрешения заранее — иначе системные окна закроют экран
for p in POST_NOTIFICATIONS RECORD_AUDIO READ_CALENDAR WRITE_CALENDAR; do
  adb shell pm grant "$BUNDLE" "android.permission.$p" 2>/dev/null || true
done

launch() { adb shell monkey -p "$BUNDLE" -c android.intent.category.LAUNCHER 1 >/dev/null; }
# закрыть приложение, как человек: сначала свернуть — иначе запуск примет остановку за вылет
stop_app() {
  adb shell input keyevent KEYCODE_HOME
  sleep 2
  adb shell am force-stop "$BUNDLE"
}
app_pid() { adb shell pidof "$BUNDLE" | tr -d '\r' | awk '{print $1}'; }

# Процесс экрана (WebView). Его закрывает система, когда телефону не хватает памяти; kill -9 — то же самое:
# приложение получает onRenderProcessGone с crashed=false, как в отчётах людей. Нужен adb root (образ google_apis)
screen_pid() { adb shell ps -A -o PID,NAME | tr -d '\r' | awk '/sandboxed_process/ {print $1}' | tail -n 1; }
kill_screen() {
  local pid
  pid=$(screen_pid)
  [ -n "$pid" ] && adb shell kill -9 "$pid"
  echo "экран закрыт: процесс ${pid:-не найден}"
}
# дождаться нового процесса экрана вместо старого ($1)
wait_screen() {
  local i now
  for i in $(seq 60); do
    now=$(screen_pid)
    [ -n "$now" ] && [ "$now" != "${1:-}" ] && return 0
    sleep 0.5
  done
  return 1
}

CHECKS=""
# проверка самого скрипта — в тот же отчёт: имя, 0 — прошла, подробности
note() {
  local kind=pass
  [ "$2" = 0 ] || kind=fail
  CHECKS+="SMTEST {\"kind\":\"$kind\",\"name\":\"$1\",\"ms\":0,\"detail\":\"$3\",\"message\":\"$3\"}"$'\n'
}

field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" <<<"$2"; }

run_phase() {
  local n=$1 log="$OUT/android-phase$1.log" seen=0 deadline=$((SECONDS + 600))
  adb logcat -c
  adb logcat -v brief >"$log" 2>&1 &
  local logpid=$!
  launch
  while ((SECONDS < deadline)); do
    # без mapfile: на macOS старый bash 3.2
    while IFS= read -r l; do
      seen=$((seen + 1))
      local json=${l#SMTEST } kind
      kind=$(field kind "$json")
      if [ "$kind" = shot ]; then
        adb exec-out screencap -p >"$OUT/shots/android-$n-$(printf %02d "$seen")-$(field name "$json").png"
      elif [ "$kind" = kill ]; then
        local was
        was=$(app_pid)
        kill_screen
        sleep 3
        [ "$(app_pid)" = "$was" ]
        note 'экран закрыли на глазах: приложение не исчезло' $? "процесс $was → $(app_pid)"
      elif [ "$kind" = kill-hidden ]; then
        adb shell input keyevent KEYCODE_HOME
        sleep 3
        local before
        before=$(app_pid)
        kill_screen
        sleep 4
        [ "$(app_pid)" = "$before" ] && [ -z "$(screen_pid)" ]
        note 'экран закрыли у свёрнутого: приложение живо и не строит экран в фоне' $? "процесс $before → $(app_pid), экран: $(screen_pid)"
        launch
      elif [ "$kind" = done ]; then
        kill "$logpid" 2>/dev/null
        return 0
      fi
    done < <(grep -o 'SMTEST {.*}' "$log" | tail -n +$((seen + 1)))
    sleep 0.5
  done
  echo "::error::Самопроверка Android, запуск $n: не закончилась за 10 минут"
  adb exec-out screencap -p >"$OUT/shots/android-$n-timeout.png"
  kill "$logpid" 2>/dev/null
  return 1
}

run_phase 1
sleep 3
adb shell am force-stop "$BUNDLE"
sleep 2
run_phase 2

# Третий запуск: система закрывает экран (нехватка памяти) — на глазах, у свёрнутого приложения и раз за разом
sleep 3
stop_app
adb root
sleep 3
adb wait-for-device
run_phase 3

ask_screen() {
  local old i ui xy
  stop_app
  sleep 2
  launch
  old=""
  for i in 1 2 3; do
    wait_screen "$old" || { note 'экран закрывают раз за разом' 1 "после $((i - 1)) закрытий экран не открылся заново"; return; }
    sleep 2
    old=$(screen_pid)
    kill_screen
  done
  sleep 3
  adb exec-out screencap -p >"$OUT/shots/android-3-ask.png"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  ui=$(adb shell cat /sdcard/ui.xml | tr -d '\r' | grep -oE '<node [^>]*text="(Open again|Открыть снова)"[^>]*>' | head -n 1)
  [ -n "$ui" ]
  note 'третье закрытие за минуту: вместо исчезновения — объяснение и кнопка' $? "$([ -n "$ui" ] && echo 'кнопка на экране' || echo 'кнопки нет')"
  [ -n "$ui" ] || return
  xy=$(sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' <<<"$ui" | awk '{print int(($1+$3)/2), int(($2+$4)/2)}')
  adb shell input tap $xy
  wait_screen "$old"
  note 'кнопка открывает приложение снова' $? "нажатие $xy"
  sleep 8
  adb exec-out screencap -p >"$OUT/shots/android-3-again.png"
}
ask_screen
printf '%s' "$CHECKS" >>"$OUT/android-phase3.log"
exit 0
