/**
 * Крайний срок: месяц и «напомнить накануне и в этот день». В окне задачи раскрывается под чипом,
 * из меню строки открывается отдельным листом (DeadlineSheet). Повторное касание дня срок снимает.
 */
import { t, nw } from '../../../i18n/index';
import { DateGrid } from '../../../ui/kit/date/DateGrid';
import { Switch } from '../../../ui/kit/Switch';
import { Sheet } from '../../../ui/sheet/Sheet';
import { todayYmd } from '../../../utils/mapTasks';
import { deadlineOf, deadlineTone, pastDeadline } from '../../deadline';
import { dayLabel, daysBetween, longDate, type TaskItem } from '../../model';
import { updateTask, useTasks } from '../../store';
import { askNotifyIfNeeded } from '../../sync';
import '../detail/detail.css';

/** «пятница, 15 января — осталось 3 недели» */
function line(task: TaskItem, deadline: string, today: string): string {
  if (pastDeadline(task)) return t('Дата задачи позже крайнего срока: {day}', { day: dayLabel(task.date!, today) });
  const left = daysBetween(today, deadline);
  const day = longDate(deadline);
  if (left < 0) return t('{day} — срок прошёл', { day });
  if (left === 0) return t('{day} — срок сегодня', { day });
  return t('{day} — осталось {n}', { day, n: nw(left, 'день', 'дня', 'дней') });
}

export function DeadlinePage({ task, onChange }: { task: TaskItem; onChange?: () => void }) {
  const today = todayYmd();
  const deadline = deadlineOf(task);
  const save = (p: Partial<TaskItem>) => {
    updateTask(task.id, p);
    onChange?.();
  };
  return (
    <div className="tdx-dl">
      <p className={`tdx-dl-line${deadline && (pastDeadline(task) || deadlineTone(deadline, today) === 'due') ? ' is-due' : ''}`} aria-live="polite">
        {deadline ? line(task, deadline, today) : t('День, позже которого нельзя. Дата задачи остаётся днём, когда вы её делаете.')}
      </p>
      <DateGrid
        value={deadline}
        today={today}
        label={t('Крайний срок')}
        onChange={(d) => {
          save({ deadline: d });
          if (d && d >= today && !task.deadlineQuiet) void askNotifyIfNeeded();
        }}
      />
      {deadline && (
        <div className="tdx-dl-rem">
          <span>
            {t('Напомнить накануне и в этот день')}
            <small>{t('в 9:00')}</small>
          </span>
          <Switch checked={!task.deadlineQuiet} onChange={(v) => save({ deadlineQuiet: v ? undefined : true })} label={t('Напомнить накануне и в этот день')} />
        </div>
      )}
    </div>
  );
}

export function DeadlineSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const task = useTasks((s) => s.data?.tasks.find((x) => x.id === id));
  if (!task) return null;
  return (
    <Sheet title={t('Крайний срок')} width={432} onClose={onClose} primary={{ label: t('Готово'), onClick: onClose }} secondary={deadlineOf(task) ? { label: t('Убрать срок'), onClick: () => (updateTask(id, { deadline: undefined }), onClose()) } : undefined}>
      <DeadlinePage task={task} />
    </Sheet>
  );
}
