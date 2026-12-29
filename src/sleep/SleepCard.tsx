/** «Режим сна» в «Здоровье»: план отбоя и подъёма, отметки «Ложусь спать» и «Встаю», последние семь ночей */
import { useState } from 'react';
import { Moon, SunHorizon } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { fmtSleep } from '../health/healthCore';
import { updatePlannerDay } from '../ritual/day';
import { toast } from '../store/appStore';
import { autoEvents } from '../tasks/autoEvents';
import { useTasks } from '../tasks/store';
import { syncSoon } from '../tasks/sync';
import type { PlannerData } from '../types';
import { hapticSuccess } from '../ui/haptics';
import { IconTile } from '../ui/icons';
import { TimeField } from '../ui/kit/time/TimeField';
import { ListCell, ListRow, ListSection } from '../ui/list';
import { fromYmd, todayYmd } from '../utils/mapTasks';
import { atNight, nightDay, nights, planned, planOf } from './model';
import SleepSheet from './SleepSheet';
import './sleep.css';

type What = 'bed' | 'up';
const two = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number | undefined) => {
  if (!ms) return undefined;
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** Записать отбой или подъём; 0 — снять отметку (пустое место другое устройство вернуло бы) */
const put = (day: string, what: What, at: number) => updatePlannerDay(day, (d) => ({ ...d, sleep: { ...d.sleep, [what]: at } })).then(() => syncSoon(1500));

export function SleepCard({ days }: { days: PlannerData['days'] }) {
  const tasks = useTasks((s) => s.data?.tasks);
  const [open, setOpen] = useState(false);
  const plan = planOf(autoEvents('sleep-bed', tasks)[0], autoEvents('sleep-up', tasks)[0]);
  const today = todayYmd();
  // вечером — уже следующая ночь, пока в ней не отметили подъём
  const night = nightDay(new Date());
  const cur = days[night]?.sleep;
  const { list, avg } = nights(days, today);
  const max = Math.max(plan ? planned(plan) : 480, ...list.map((x) => x.min ?? 0));

  const mark = (what: What) => {
    const day = what === 'up' ? today : night;
    const was = days[day]?.sleep?.[what] ?? 0;
    const now = Date.now();
    hapticSuccess();
    void put(day, what, now);
    toast(what === 'bed' ? t('Отбой в {time}. Доброй ночи!', { time: clock(now)! }) : t('Подъём в {time}. Доброе утро!', { time: clock(now)! }), { label: t('Отменить'), run: () => void put(day, what, was) });
  };
  const edit = (what: What, v: string | undefined) => void put(night, what, v ? atNight(night, v, what) : 0);

  return (
    <ListSection header={t('Режим сна')} footer={avg ? t('В среднем за неделю: {time}', { time: fmtSleep(avg) }) : t('Отмечайте отбой и подъём — здесь появится, сколько вы спите.')}>
      <ListRow
        icon={<IconTile icon={Moon} tone="indigo" size="list" />}
        title={plan ? t('Отбой {bed}, подъём {up}', { bed: plan.bed, up: plan.up }) : t('Настроить отбой и подъём')}
        subtitle={plan ? (plan.alarm ? t('Утром разбудит будильник') : t('Утром придёт уведомление')) : t('Вечером напомним, утром разбудит будильник')}
        chevron
        onClick={() => setOpen(true)}
      />
      <ListCell className="slp-acts">
        <button type="button" className="btn btn-tinted" onClick={() => mark('bed')}>
          <Moon size={18} weight="fill" /> {t('Ложусь спать')}
        </button>
        <button type="button" className="btn btn-tinted" onClick={() => mark('up')}>
          <SunHorizon size={18} weight="fill" /> {t('Встаю')}
        </button>
      </ListCell>
      {(!!cur?.bed || !!cur?.up) && (
        <>
          <TimeField label={t('Легли')} value={clock(cur?.bed)} onChange={(v) => edit('bed', v)} optional />
          <TimeField label={t('Встали')} value={clock(cur?.up)} onChange={(v) => edit('up', v)} optional />
        </>
      )}
      {!!avg && (
        <ListCell>
          <div className="slp-week">
            {list.map((x) => (
              <span key={x.date} className="slp-bar" role="img" aria-label={`${fmtDate(fromYmd(x.date), { weekday: 'long' })}: ${x.min ? fmtSleep(x.min) : t('нет записи')}`}>
                <i style={{ height: `${x.min ? Math.max(8, Math.round((x.min / max) * 100)) : 3}%` }} className={x.min ? '' : 'is-none'} />
                <small>{fmtDate(fromYmd(x.date), { weekday: 'short' })}</small>
              </span>
            ))}
          </div>
        </ListCell>
      )}
      {open && <SleepSheet onClose={() => setOpen(false)} />}
    </ListSection>
  );
}
