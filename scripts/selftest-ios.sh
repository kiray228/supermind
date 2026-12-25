#!/usr/bin/env bash
# Самопроверка на симуляторе iPhone или iPad (CI, SIM_KIND=iPad): установить тестовую сборку, запустить, снимать экраны
# по сигналу приложения («SMTEST {"kind":"shot"…}»), перезапустить и прогнать второй раз (данные сохранились?).
# Использование: scripts/selftest-ios.sh путь/к/App.app [папка-результатов]
set -uo pipefail
APP="$1"
OUT="${2:-selftest-out}"
BUNDLE=app.twomind.mindmap
mkdir -p "$OUT/shots"

ts() { echo "[$(date +%H:%M:%S)] $*"; }
# команда с пределом времени в секундах (в macOS нет timeout): зависший simctl или applesimutils не съедает всё время задачи
limit() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }

# нагрузка машины раз в 2 минуты: свободная память, своп и самые прожорливые процессы
# (на образе xcode-27 машина задыхалась, пока работал симулятор, и журнал пропадал вместе с задачей)
load() {
  ts "нагрузка: память свободна $(memory_pressure 2>/dev/null | sed -n 's/.*percentage: //p'), своп $(sysctl -n vm.swapusage | awk '{print $6}')"
  ps -Ao pcpu=,rss=,comm= -r | head -n 4 | awk '{c=$3; for (i = 4; i <= NF; i++) c = c " " $i; n = split(c, a, "/"); printf "    %5s%% %6d МБ  %s\n", $1, $2 / 1024, a[n]}'
}
ts "машина: $(sysctl -n hw.ncpu) ядра, $(($(sysctl -n hw.memsize) / 1073741824)) ГБ памяти, macOS $(sw_vers -productVersion)"
load
( while sleep 120; do load; done ) &
MONITOR=$!
trap 'kill $MONITOR 2>/dev/null' EXIT

# индексация Spotlight на свежей машине GitHub занимает до полутора ядер из трёх, пока симулятор запускает приложение
[ -n "${GITHUB_ACTIONS:-}" ] && limit 30 sudo -n mdutil -a -i off >/dev/null 2>&1

# iPhone (или iPad: SIM_KIND=iPad) из установленных симуляторов. Список идёт от старых iOS к новым:
# по умолчанию — самая новая iOS (иначе не проверить AlarmKit из iOS 26), SIM_OS=oldest — самая старая
KIND="${SIM_KIND:-iPhone}"
OSES=$(xcrun simctl list devices available | sed -n 's/^-- \(iOS .*\) --$/\1/p')
[ "${SIM_OS:-newest}" = oldest ] || OSES=$(echo "$OSES" | tail -r)
UDID=""
while IFS= read -r os; do
  list=$(xcrun simctl list devices available | awk -v h="-- $os --" '/^-- /{on=($0==h);next} on' | grep -E "^ +$KIND")
  UDID=$(echo "$list" | grep -m1 -E ' Pro (\(|[0-9])' | grep -oE '[0-9A-F-]{36}')
  [ -z "$UDID" ] && UDID=$(echo "$list" | grep -m1 -oE '[0-9A-F-]{36}')
  [ -n "$UDID" ] && break
done <<<"$OSES"
[ -z "$UDID" ] && { echo "::error::нет симулятора $KIND"; exit 1; }
ts "Симулятор: $os, $(xcrun simctl list devices | grep "$UDID" | sed 's/^ *//')"
xcrun simctl boot "$UDID" 2>/dev/null || true
limit 600 xcrun simctl bootstatus "$UDID" -b >/dev/null || echo "::warning::симулятор не загрузился за 10 минут"
ts "установка"
limit 300 xcrun simctl install "$UDID" "$APP"
# микрофон, распознавание речи, фото, календарь — заранее, иначе системные окна закроют экран
ts "разрешения"
limit 60 xcrun simctl privacy "$UDID" grant all "$BUNDLE" 2>/dev/null || true
limit 60 xcrun simctl privacy "$UDID" grant calendar "$BUNDLE" || true
# уведомления simctl не выдаёт — через applesimutils (иначе системный вопрос висит и блокирует напоминания)
if command -v applesimutils >/dev/null; then
  limit 180 applesimutils --byId "$UDID" --bundle "$BUNDLE" --setPermissions notifications=YES,microphone=YES,speech=YES,calendar=YES ||
    echo "::warning::applesimutils не выдал разрешения (код $?)"
fi

field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p" <<<"$2"; }

run_phase() {
  # 10 минут на запуск и отдельно 10 минут на проверки: 25.12.2026 симулятор открывал приложение 7 минут,
  # и на экраны времени не осталось
  local n=$1 log="$OUT/ios-phase$1.log" seen=0 from=$SECONDS deadline=$((SECONDS + 600))
  : >"$log"
  ts "запуск $n"
  xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE" >"$log" 2>&1 &
  local pid=$!
  while ((SECONDS < deadline)); do
    # без mapfile: на macOS старый bash 3.2
    while IFS= read -r l; do
      if ((seen == 0)); then
        ts "приложение ответило через $((SECONDS - from)) с"
        ((SECONDS - from > 120)) && echo "::warning::запуск $n: приложение ответило только через $((SECONDS - from)) с"
        deadline=$((SECONDS + 600))
      fi
      seen=$((seen + 1))
      local json=${l#SMTEST } kind
      kind=$(field kind "$json")
      if [ "$kind" = shot ]; then
        ts "снимок $(field name "$json")"
        limit 30 xcrun simctl io "$UDID" screenshot "$OUT/shots/ios-$n-$(printf %02d "$seen")-$(field name "$json").png" >/dev/null 2>&1
      elif [ "$kind" = fail ]; then
        ts "провал: $(field name "$json")"
      elif [ "$kind" = done ]; then
        ts "запуск $n закончен"
        kill "$pid" 2>/dev/null
        return 0
      fi
    done < <(grep -o 'SMTEST {.*}' "$log" | tail -n +$((seen + 1)))
    sleep 0.5
  done
  if ((seen == 0)); then echo "::error::Самопроверка iOS, запуск $n: приложение не ответило за 10 минут"
  else echo "::error::Самопроверка iOS, запуск $n: не закончилась за 10 минут после первого ответа"; fi
  load
  echo "последние сигналы приложения:"; grep -o 'SMTEST {.*}' "$log" | tail -n 5 | cut -c1-200
  limit 30 xcrun simctl io "$UDID" screenshot "$OUT/shots/ios-$n-timeout.png" >/dev/null 2>&1
  kill "$pid" 2>/dev/null
  return 1
}

run_phase 1
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
sleep 2
run_phase 2
load
# выключить симулятор: включённый, он держит процессор и память, и следующие шаги (отчёт, iPad) идут медленно
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
limit 120 xcrun simctl shutdown "$UDID" 2>/dev/null || true
ts "симулятор выключен"
exit 0
