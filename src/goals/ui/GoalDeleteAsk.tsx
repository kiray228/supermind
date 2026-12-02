/** Вопрос «Удалить цель?» деревом последствий: этапы, шаги, история — удалятся; задачи и счёт-копилка — останутся */
import { useTaskLookup } from './parts';
import { goalProgress, type Goal } from '../model';
import { deleteGoal } from '../store';
import { useFinance } from '../../finance/store';
import { DeleteAsk } from '../../habits/sheetParts';
import { t, tn } from '../../i18n/index';

export function GoalDeleteAsk({ goal, onDone, onClose }: { goal: Goal; onDone?: () => void; onClose: () => void }) {
  const look = useTaskLookup();
  const acc = useFinance((s) => (goal.savings ? s.data?.accounts.find((a) => a.id === goal.savings!.accountId) : undefined));
  const steps = goal.stages.reduce((n, s) => n + s.steps.length, 0);
  const tasks = new Set([...goal.taskIds, ...goal.stages.flatMap((s) => s.taskIds)]).size;
  const lose = [
    ...(goal.stages.length ? [t('{n} {stages} и {k} {steps}', { n: goal.stages.length, stages: tn(goal.stages.length, 'этап', 'этапа', 'этапов'), k: steps, steps: tn(steps, 'шаг', 'шага', 'шагов') })] : []),
    ...(goal.history.length ? [t('История: {n} {items}', { n: goal.history.length, items: tn(goal.history.length, 'запись', 'записи', 'записей') })] : []),
    ...(goal.notes.trim() || goal.why.trim() ? [t('Заметки и «зачем мне это»')] : []),
  ];
  const keep = [
    ...(tasks ? [t('{n} {tasks} останутся в «Задачах»', { n: tasks, tasks: tn(tasks, 'задача', 'задачи', 'задач') })] : []),
    ...(acc ? [t('Счёт «{name}» и деньги на нём останутся', { name: acc.name })] : []),
  ];
  return (
    <DeleteAsk
      title={t('Удалить цель?')}
      root={{ icon: <span className="gl-ask-ic">{goal.emoji || '🎯'}</span>, title: goal.title || t('Без названия'), sub: t('Прогресс {pct}%', { pct: goalProgress(goal, look) }) }}
      lose={lose.length ? lose : [t('Цель и её прогресс')]}
      keep={keep}
      onYes={() => {
        deleteGoal(goal.id);
        onDone?.();
      }}
      onClose={onClose}
    />
  );
}
