/**
 * Поля плана недели (лист «План недели» и шаг утреннего ритуала): три результата и подсказки — ближайшие шаги целей.
 * Подсказку вставляют касанием; строка остаётся связана с шагом, и отметка «получилось» закроет его в цели.
 */
import { useEffect, useMemo } from 'react';
import { ensureGoalPlanner, ensureGoals, useGoals } from '../goals/store';
import { weekHints } from '../goals/today';
import { useTaskLookup } from '../goals/ui/parts';
import { ensureTasks, useTasks } from '../tasks/store';
import { Chip } from '../ui/kit/Chip';
import { Field } from '../ui/kit/Field';
import { hapticSelect } from '../ui/haptics';
import { todayYmd } from '../utils/mapTasks';
import { t } from '../i18n/index';
import { WEEK_GOALS_MAX, type PlanDraft } from './model';

const PLACEHOLDERS = [t('Например: сдать отчёт'), t('Например: 3 тренировки'), t('Например: дочитать книгу')];

/** Три строки плана; недостающие — пустые */
export const weekDrafts = (list: readonly PlanDraft[] = []): PlanDraft[] =>
  Array.from({ length: WEEK_GOALS_MAX }, (_, i) => ({ text: list[i]?.text ?? '', goalId: list[i]?.goalId, stepId: list[i]?.stepId }));

export function WeekFields({ drafts, onChange, autoFocus }: { drafts: PlanDraft[]; onChange: (fn: (cur: PlanDraft[]) => PlanDraft[]) => void; autoFocus?: boolean }) {
  const goals = useGoals((s) => s.data);
  const loaded = useTasks((s) => !!s.data);
  const look = useTaskLookup();
  useEffect(() => {
    void ensureGoals().catch(() => undefined);
    void ensureTasks();
    ensureGoalPlanner();
  }, []);
  const taken = drafts.map((d) => d.stepId ?? '').join('|');
  const hints = useMemo(
    () => (goals && loaded ? weekHints(goals, look, todayYmd(), new Set(taken.split('|'))) : []),
    [goals, loaded, look, taken],
  );
  const set = (i: number, d: PlanDraft) => onChange((cur) => cur.map((x, k) => (k === i ? d : x)));
  const free = drafts.findIndex((d) => !d.text.trim());
  return (
    <div className="wp-fields">
      {drafts.map((d, i) => {
        const goal = d.goalId ? goals?.goals.find((g) => g.id === d.goalId) : undefined;
        return (
          <div key={i} className="wp-field">
            <Field
              label={t('Результат {n}', { n: i + 1 })}
              value={d.text}
              placeholder={PLACEHOLDERS[i]}
              maxLength={140}
              autoFocus={autoFocus && i === 0}
              enterKeyHint={i < WEEK_GOALS_MAX - 1 ? 'next' : 'done'}
              // стёрли строку — связь с шагом цели уходит вместе с ней
              onChange={(text) => set(i, text.trim() ? { ...d, text } : { text })}
            />
            {goal && d.stepId && (
              <Chip kind="value" icon={<span aria-hidden>{goal.emoji || '🎯'}</span>} onClear={() => set(i, { text: d.text })} clearLabel={t('Отвязать от цели: {title}', { title: goal.title })}>
                {goal.title}
              </Chip>
            )}
          </div>
        );
      })}
      {hints.length > 0 && free >= 0 && (
        <div className="wp-hints">
          <span className="wp-hints-h">{t('Из ваших целей')}</span>
          {hints.map((h) => (
            <button
              key={h.goalId + h.stepId}
              type="button"
              className="wp-hint"
              onClick={() => {
                hapticSelect();
                set(free, { text: h.text, goalId: h.goalId, stepId: h.stepId });
              }}
            >
              <span aria-hidden="true">{h.emoji}</span>
              <span className="wp-hint-x">
                <b className="ellipsis">{h.text}</b>
                <small className="ellipsis">{h.goal}</small>
              </span>
              <span className="wp-hint-add" aria-hidden="true">
                +
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
