/** «🍅 1/4» — сколько помидоров из плана сделано: в строке задачи, у таймера фокуса */
import { t } from '../../i18n/index';
import type { TaskItem } from '../model';
import { pomosDone } from '../pomos';
import { useTasks } from '../store';

export function PomoTag({ done, of }: { done: number; of: number }) {
  return (
    <span className="tk-pomos" title={t('Помидоров: {done} из {total}', { done, total: of })}>
      <span aria-hidden="true">
        🍅 {done}/{of}
      </span>
      <span className="sr-only">{t('Помидоров: {done} из {total}', { done, total: of })}</span>
    </span>
  );
}

/** В строке задачи (плана нет — ничего) */
export function TaskPomos({ task }: { task: TaskItem }) {
  const done = useTasks((s) => (task.pomos && s.data ? pomosDone(task, s.data.focus, s.data.log) : 0));
  return task.pomos ? <PomoTag done={done} of={task.pomos} /> : null;
}
