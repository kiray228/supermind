/** «Напомнить о пункте»: время в день задачи; у задачи без даты — ещё и день */
import { useState } from 'react';
import { t } from '../../../i18n/index';
import { DateField } from '../../../ui/kit/date/DateField';
import { TimeField } from '../../../ui/kit/time/TimeField';
import { Sheet } from '../../../ui/sheet/Sheet';
import { todayYmd } from '../../../utils/mapTasks';
import { checkAt, suggestRemind, type CheckRemind } from '../../checkRemind';
import { dayLabelInline, type ChecklistItem, type TaskItem } from '../../model';

export function CheckRemindSheet({ task, item, onSave, onClose }: {
  task: Pick<TaskItem, 'date' | 'time' | 'repeat'>;
  item: ChecklistItem;
  onSave(r: CheckRemind | undefined): void;
  onClose(): void;
}) {
  const [now] = useState(() => new Date());
  const [r, setR] = useState<CheckRemind>(() => item.remind ?? suggestRemind(task, now));
  const at = checkAt(task, { remind: r });
  const past = !!at && at.at <= now.getTime();
  // день задачи: у повторяющейся — каждый её день
  const day = r.on || !task.date ? '' : task.repeat ? t('В каждый день этой задачи') : t('В день задачи: {day}', { day: dayLabelInline(task.date, todayYmd()) });
  const save = () => {
    onSave(r);
    onClose();
  };
  return (
    <Sheet
      title={t('Напомнить о пункте')}
      onClose={onClose}
      width={420}
      primary={{ label: t('Готово'), onClick: save }}
      secondary={item.remind ? { label: t('Не напоминать'), onClick: () => (onSave(undefined), onClose()) } : undefined}
    >
      <div className="tdx-rem">
        <p className="tdx-rem-tx">{item.text}</p>
        {(!!r.on || !task.date) && <DateField label={t('День')} value={r.on} min={todayYmd()} onChange={(on) => on && setR({ ...r, on })} />}
        <TimeField label={t('Время')} value={r.time} onChange={(time) => time && setR({ ...r, time })} />
        {(past || day) && <p className="tdx-rem-sub">{past ? (task.repeat ? t('Сегодня это время уже прошло — напомню в следующий раз') : t('Это время уже прошло')) : day}</p>}
      </div>
    </Sheet>
  );
}
