/** Окно «Режим сна» (№33): отбой, подъём, дни, напоминание и будильник */
import { useState } from 'react';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { autoEvents, dropAutoEvents, setAutoEvents } from '../tasks/autoEvents';
import { useTasks } from '../tasks/store';
import { askAlarmPermissions, askNotifyIfNeeded } from '../tasks/sync';
import { fmtSleep } from '../health/healthCore';
import { hapticSelection, hapticSuccess } from '../ui/haptics';
import { weekdayShort } from '../ui/kit/date/label';
import { TimeField } from '../ui/kit/time/TimeField';
import { ListCell, ListSection, SelectRow, SwitchRow } from '../ui/list';
import { Sheet } from '../ui/sheet/Sheet';
import { todayYmd } from '../utils/mapTasks';
import { planned, planOf, SLEEP_DEFAULT, sleepEvents, type SleepPlan } from './model';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const BEFORE = [
  { value: '0', label: t('Вовремя') },
  { value: '15', label: t('За {n} мин', { n: 15 }) },
  { value: '30', label: t('За {n} мин', { n: 30 }) },
  { value: '60', label: t('За 1 час') },
];

export default function SleepSheet({ onClose }: { onClose(): void }) {
  const tasks = useTasks((s) => s.data?.tasks);
  const [had] = useState(() => planOf(autoEvents('sleep-bed', tasks)[0], autoEvents('sleep-up', tasks)[0]));
  const [p, setP] = useState<SleepPlan>(had ?? SLEEP_DEFAULT);
  const up = (x: Partial<SleepPlan>) => setP({ ...p, ...x });
  const toggle = (d: number) => {
    const days = p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d];
    // хотя бы один день остаётся
    if (!days.length) return;
    hapticSelection();
    up({ days });
  };

  const save = () => {
    const now = new Date();
    const e = sleepEvents(p, todayYmd(), now.getHours() * 60 + now.getMinutes(), { bed: t('Отбой'), up: t('Подъём'), note: t('Подъём в {time}', { time: p.up }) });
    setAutoEvents('sleep-bed', [e.bed]);
    setAutoEvents('sleep-up', [e.up]);
    hapticSuccess();
    if (p.alarm) void askAlarmPermissions();
    else void askNotifyIfNeeded();
    toast(t('Режим сна включён: отбой в {bed}, подъём в {up}', { bed: p.bed, up: p.up }));
    onClose();
  };
  const off = () => {
    const undo = dropAutoEvents(['sleep-bed', 'sleep-up']);
    toast(t('Режим сна выключен'), { label: t('Вернуть'), run: undo });
    onClose();
  };

  return (
    <Sheet title={t('Режим сна')} width={440} onClose={onClose} primary={{ label: had ? t('Сохранить') : t('Включить'), onClick: save }} secondary={had ? { label: t('Выключить'), onClick: off, danger: true } : undefined}>
      <ListSection footer={t('На сон остаётся {time}', { time: fmtSleep(planned(p)) })}>
        <TimeField label={t('Отбой')} value={p.bed} onChange={(v) => v && up({ bed: v })} />
        <TimeField label={t('Подъём')} value={p.up} onChange={(v) => v && up({ up: v })} />
      </ListSection>
      <ListSection header={t('Дни подъёма')}>
        <ListCell>
          <div className="kt-rep-wd" role="group" aria-label={t('Дни недели')}>
            {WEEK.map((d) => (
              <button key={d} type="button" className={`kt-rep-day${p.days.includes(d) ? ' on' : ''}`} aria-pressed={p.days.includes(d)} onClick={() => toggle(d)}>
                {weekdayShort(d)}
              </button>
            ))}
          </div>
        </ListCell>
      </ListSection>
      <ListSection>
        <SelectRow title={t('Напомнить об отбое')} value={String(p.before)} options={BEFORE.some((b) => b.value === String(p.before)) ? BEFORE : [...BEFORE, { value: String(p.before), label: t('За {n} мин', { n: p.before }) }]} onChange={(v) => up({ before: Number(v) })} />
        <SwitchRow title={t('Будильник на подъём')} subtitle={t('Звонит громко, пока не выключите')} checked={p.alarm} onChange={(alarm) => up({ alarm })} />
      </ListSection>
    </Sheet>
  );
}
