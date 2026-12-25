#!/usr/bin/env bash
# Задание на Mac — с повтором, пока GitHub не даст машину. Запускается на Linux из ios.yml и selftest.yml.
#   bash scripts/ci/mac-run.sh <workflow.yml> [-f имя=значение …]
#
# Зачем. Облачных Mac у GitHub не хватает: просьба живёт 15 минут (три попытки), потом задание снимается
# с ошибкой «The job was not acquired by Runner of type hosted». С 10 по 25.12.2026 так вышло 26 раз из 80,
# бывало по 3 часа подряд. Настройки «ждать дольше» нет: https://github.com/actions/runner-images/issues/15291
# Поэтому Mac-часть — отдельный процесс (mac-*.yml), а здесь его запускают, ждут и перезапускают, если машины не дали.
# Провал — только настоящий: ошибка сборки или проверки. Mac-процесс запускает github-actions, и письма о каждой
# неудачной попытке владельцу не приходят — только об этом, внешнем.
#
# Нужны GH_TOKEN (actions: write) и GH_REPO. Номер Mac-запуска — в $RUNNER_TEMP/mac-run (снять его при отмене).
set -uo pipefail

WORKFLOW=$1; shift
POLL=${MAC_POLL:-30}
# дольше не начинать новых попыток: у Linux-задания предел 6 часов, а Mac-задание само идёт до часа
LIMIT=${MAC_LIMIT:-16200}
LOST_MAX=2
TAG="${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}"
REF=${MAC_REF:-$GITHUB_REF_NAME}
START=$SECONDS

say() { echo "$(date -u +%H:%M:%S) $*"; }
# GitHub API изредка отвечает 5xx: одна неудача не должна ронять многочасовое ожидание
api() { local i; for i in 1 2 3 4 5; do gh api "$@" 2>/dev/null && return 0; sleep $((i * ${MAC_POLL:-5})); done; gh api "$@"; }

# сразу после слияния GitHub может ещё не видеть новый процесс
STARTED=
for i in 1 2 3 4 5; do
  gh workflow run "$WORKFLOW" --ref "$REF" -f "parent=$TAG" -f "sha=$GITHUB_SHA" "$@" && { STARTED=1; break; }
  sleep $((i * ${MAC_POLL:-10}))
done
[ -n "$STARTED" ] || { echo "::error::не удалось запустить $WORKFLOW"; exit 1; }

RUN=
for _ in $(seq 1 40); do
  RUN=$(api "repos/$GH_REPO/actions/workflows/$WORKFLOW/runs?event=workflow_dispatch&per_page=30" --jq ".workflow_runs[]|select(.display_title|endswith(\"$TAG\"))|.id" | head -1)
  [ -n "$RUN" ] && break
  sleep "${MAC_POLL:-5}"
done
[ -n "$RUN" ] || { echo "::error::запуск $WORKFLOW не появился"; exit 1; }
[ -n "${RUNNER_TEMP:-}" ] && echo "$RUN" > "$RUNNER_TEMP/mac-run"
URL="https://github.com/$GH_REPO/actions/runs/$RUN"
say "Mac-запуск: $URL"

ATTEMPT=1; NOMAC=0; LOST=0
while :; do
  while :; do
    read -r STATUS CONCLUSION N < <(api "repos/$GH_REPO/actions/runs/$RUN" --jq '[.status, (.conclusion // "-"), (.run_attempt|tostring)]|join(" ")')
    # сразу после перезапуска GitHub ещё показывает прежнюю попытку
    [ "${N:-0}" -ge "$ATTEMPT" ] && [ "$STATUS" = completed ] && break
    sleep "$POLL"
  done
  [ "$CONCLUSION" = success ] && { say "готово, попытка $ATTEMPT"; break; }

  # почему не вышло: у снятого без машины задания нет ни машины, ни шагов
  REASON=$(api "repos/$GH_REPO/actions/runs/$RUN/attempts/$ATTEMPT/jobs" --jq '
    [.jobs[]|select(.conclusion != "success" and .conclusion != "skipped")]
    | if length > 0 and all(.[]; ((.runner_name // "") == "") and ((.steps // []) | length) == 0) then "nomac" else (.[0].id // "none" | tostring) end')
  if [ "$REASON" != nomac ]; then
    if [ "$REASON" != none ] && api "repos/$GH_REPO/check-runs/$REASON/annotations" --jq '.[].message' | grep -q 'lost communication with the server' && [ "$LOST" -lt "$LOST_MAX" ]; then
      LOST=$((LOST + 1)); say "GitHub потерял связь с машиной — ещё раз ($LOST из $LOST_MAX)"
    else
      echo "::error::$WORKFLOW: $CONCLUSION — $URL"
      gh run view "$RUN" --log-failed 2>/dev/null | cut -f3- | tail -n 60
      exit 1
    fi
  else
    NOMAC=$((NOMAC + 1))
    if [ $((SECONDS - START)) -ge "$LIMIT" ]; then
      echo "::error::GitHub не дал Mac за $(((SECONDS - START) / 60)) мин (просили $NOMAC раз). Ошибки в приложении нет — запустите позже: $URL"
      exit 1
    fi
    say "GitHub не дал Mac — прошу снова (раз: $NOMAC)"
  fi
  AGAIN=
  for i in 1 2 3 4 5; do gh run rerun "$RUN" --failed && { AGAIN=1; break; }; sleep $((i * POLL)); done
  [ -n "$AGAIN" ] || { echo "::error::не удалось перезапустить $URL"; exit 1; }
  ATTEMPT=$((ATTEMPT + 1))
  sleep "$POLL"
done

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "Mac-запуск: [$RUN]($URL), попыток: $ATTEMPT$([ "$NOMAC" -gt 0 ] && echo ", GitHub не давал Mac: $NOMAC")" >> "$GITHUB_STEP_SUMMARY"
fi
