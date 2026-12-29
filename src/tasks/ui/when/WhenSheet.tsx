/**
 * «Когда» в отдельном окне (wave3): перенос из строки задачи и из «Просрочено», массовая правка, календарь.
 * Тот же инструмент, что в быстром вводе: табло «пт 27 ноя · 18:00» → ряд дней («Без даты» закреплён справа) →
 * док Дата · Время · Напомнить · Повтор + «Готово» → поле со страницами. На компьютере — окно 432 по центру.
 *
 * onDone(next, changed): next — все поля «когда» (пустые — undefined), changed — что человек менял сам.
 * Для массовой правки берите только changed (planBulkWhen): то, что подстроилось само (напоминания по умолчанию
 * при новой дате, день от времени), в changed не попадает. После onDone окно закрывается (onClose).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarBlank, Clock, Repeat } from '@phosphor-icons/react';
import { t, nw } from '../../../i18n/index';
import { fmtDate } from '../../../i18n/dates';
import { Sheet } from '../../../ui/sheet/Sheet';
import { DatePresets } from '../../../ui/kit/date/DatePresets';
import { dateLine, dockDate } from '../../../ui/kit/date/label';
import { Dock, type DockItem } from '../../../ui/kit/dock/Dock';
import { FieldArea } from '../../../ui/kit/dock/FieldArea';
import { Instrument } from '../../../ui/kit/dock/Instrument';
import { hapticSuccess, hapticTick } from '../../../ui/haptics';
import type { ID } from '../../../types';
import { durationLabel, minutesOf, timeOf, type RepeatRule } from '../../model';
import { tasksData, useTasks } from '../../store';
import {
  busyIntervals,
  clearDate,
  dayLoad,
  draftOf,
  draftWhen,
  setDate,
  whenCtx,
  type When,
  type WhenDraft,
  type WhenFields,
} from '../../when';
import { DatePage } from './DatePage';
import { ReminderShelf } from './ReminderShelf';
import { RepeatShelf } from './RepeatShelf';
import { TimePage } from './TimePage';
import { remsShort, repShort } from './timeWords';
import { touched } from './whenChange';
import '../detail/detail.css';

export type WhenPage = 'date' | 'time' | 'rem' | 'rep';

export interface WhenSheetProps {
  /** текущее «когда» (для нескольких задач — commonWhen из bulkWhen.ts: разные значения — undefined) */
  value: Partial<When>;
  onDone(next: WhenFields, changed: (keyof When)[]): void;
  onClose(): void;
  title?: string;
  /** какую страницу открыть */
  start?: 'date' | 'time';
  /** правка нескольких задач: «3 задачи» */
  count?: number;
  /** задача, которую переносят: сама себе она не мешает в занятости дня */
  exclude?: ID;
  /** правка нескольких задач: поля, в которых задачи расходятся (commonWhen → undefined) — табло пишет «Разные дни» */
  mixed?: (keyof When)[];
  /** дата обязательна (перенос одного повтора серии): нет «Без даты», повторное касание дня её не снимает */
  dated?: boolean;
}

const at = (d: string) => new Date(`${d}T12:00:00`);

/** Табло: «пт 27 ноя · 18:00–19:30»; у нескольких задач с разными днями — «Разные дни · 18:00» */
function boardMain(d: WhenDraft, mix: (keyof When)[]): string {
  const time = d.time
    ? `${d.time}${d.duration ? `–${timeOf(minutesOf(d.time) + d.duration)}` : ''}`
    : mix.includes('time')
      ? t('разное время')
      : t('Весь день');
  if (mix.includes('date')) return `${t('Разные дни')} · ${time}`;
  if (!d.date) return t('Без даты');
  const day = fmtDate(at(d.date), { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\.(?=\s|$)/g, '');
  return `${day} · ${time}`;
}

/** Вторая строка табло: напоминания и повтор словами */
function boardSub(d: WhenDraft, load: number, mix: (keyof When)[], timeSet: boolean, remOwn: boolean): string {
  if (mix.includes('date')) return timeSet ? t('День у каждой задачи останется свой') : t('Время и напоминания у каждой задачи останутся свои');
  if (!d.date) return t('Выберите день или оставьте без даты');
  const parts = [dateLine(d.date, load).replace(/^.*? — /, '')];
  if (d.time && d.duration) parts.push(durationLabel(d.duration));
  if (d.reminders.length && remOwn) parts.push(remsShort(d.reminders, !!d.time));
  if (d.repeat) parts.push(repShort(d.repeat));
  return parts.join(' · ');
}

/** Повтор на кнопке дока, ≤ 7 знаков */
function dockRepeat(r: RepeatRule): string {
  if (r.freq === 'daily') return t('Ежедн.');
  if (r.freq === 'weekly') {
    const wd = r.weekdays ?? [];
    return wd.length === 5 && [1, 2, 3, 4, 5].every((x) => wd.includes(x)) ? t('Будни') : t('Еженед.');
  }
  return r.freq === 'monthly' ? t('Ежемес.') : t('Ежегод.');
}

/** Напоминание на кнопке дока, ≤ 7 знаков: «−10 мин», «−1 ч», «9:00» */
function dockReminder(list: number[], timed: boolean): string {
  const off = list[0];
  if (!timed) return timeOf((((off % 1440) + 1440) % 1440)).replace(/^0(?=\d)/, '');
  const m = -off;
  if (m <= 0) return t('Вовремя');
  if (m % 1440 === 0) return `−${t('{n} дн.', { n: m / 1440 })}`;
  if (m % 60 === 0) return `−${t('{h} ч', { h: m / 60 })}`;
  return `−${t('{n} мин', { n: m })}`;
}

export function WhenSheet({ value, onDone, onClose, title, start = 'date', count, exclude, mixed, dated }: WhenSheetProps) {
  const ctx = useMemo(() => whenCtx(tasksData()?.prefs), []);
  const [draft, setDraft] = useState<WhenDraft>(() => draftOf(value));
  const [changed, setChanged] = useState<(keyof When)[]>([]);
  const [page, setPage] = useState<WhenPage>(start);
  const done = useRef(false);
  // у задач разные дни: «Без даты» не предлагаем выбранным (для этого есть пункт меню), ряд дней не меняется
  const [noneChip] = useState(() => !dated && !mixed?.includes('date'));
  const data = useTasks((s) => s.data);

  const change = (next: WhenDraft, also: (keyof When)[] = []) => {
    const keys = [...touched(draft, next), ...also];
    if (keys.length) setChanged((was) => [...new Set([...was, ...keys])]);
    setDraft(next);
  };
  // дата обязательна — снять её нельзя (ни чипом, ни повторным касанием дня)
  const changeDate = (next: WhenDraft) => {
    if (dated && !next.date) return hapticTick();
    change(next);
  };
  // у задач разное время: «Весь день» ничего не меняет в черновике, но человек выбрал его для всех
  const changeTime = (next: WhenDraft) =>
    change(next, mixed?.includes('time') && !next.time && !draft.time && !touched(draft, next).length ? ['time', 'duration'] : []);

  const day = draft.date ?? ctx.today;
  const busy = useMemo(() => (data ? busyIntervals(data.tasks, day, { today: ctx.today, exclude, shifts: data }) : []), [data, day, ctx.today, exclude]);
  const load = useMemo(() => (data && draft.date ? (dayLoad(data.tasks, draft.date, draft.date, { today: ctx.today, exclude }).get(draft.date) ?? 0) : 0), [data, draft.date, ctx.today, exclude]);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    hapticSuccess();
    onDone(draftWhen(draft), changed);
    onClose();
  };

  /** поля, где задачи расходятся и человек их ещё не трогал */
  const mix = (mixed ?? []).filter((k) => !changed.includes(k));
  // у задач разное время и человек не трогал напоминания: подставленные сами к задачам не уйдут — не показываем их
  const remOwn = !mix.includes('time') || changed.includes('reminders');
  const timed = !!draft.time;
  const items: DockItem[] = [
    {
      id: 'date',
      icon: <CalendarBlank weight={draft.date ? 'fill' : 'regular'} />,
      label: t('Дата@@dock'),
      value: draft.date ? dockDate(draft.date, ctx.today) : undefined,
      set: !!draft.date,
      aria: `${t('Дата')}: ${draft.date ? fmtDate(at(draft.date), { weekday: 'long', day: 'numeric', month: 'long' }) : t('Без даты')}`,
    },
    {
      id: 'time',
      icon: <Clock weight={timed ? 'fill' : 'regular'} />,
      label: t('Время@@dock'),
      value: draft.time,
      set: timed,
      aria: `${t('Время')}: ${draft.time ?? t('Весь день')}`,
    },
    {
      id: 'rem',
      icon: <Bell weight={draft.reminders.length ? 'fill' : 'regular'} />,
      label: t('Напомн.'),
      value: draft.reminders.length ? dockReminder(draft.reminders, timed) : undefined,
      set: draft.reminders.length > 0,
      aria: `${t('Напомнить')}: ${draft.reminders.length ? remsShort(draft.reminders, timed) : t('Не напоминать')}`,
    },
    {
      id: 'rep',
      icon: <Repeat weight={draft.repeat ? 'bold' : 'regular'} />,
      label: t('Повтор@@dock'),
      value: draft.repeat ? dockRepeat(draft.repeat) : undefined,
      set: !!draft.repeat,
      aria: `${t('Повтор')}: ${draft.repeat ? repShort(draft.repeat) : t('Не повторять')}`,
    },
  ];

  // Enter — готово. Слушаем документ: фокус чаще всего на самом окне (после открытия, после касания чипа), а не внутри.
  // Поля ввода — свой Enter. Кнопка, на которую пришли с клавиатуры (Tab, стрелки), нажимается своим Enter;
  // после мыши Enter — «Готово», а не повторное нажатие дня (оно сняло бы дату)
  const box = useRef<HTMLDivElement>(null);
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => {
    // чем пришли к кнопке: :focus-visible не годится — Chrome включает его от самого нажатия Enter
    let keys = false;
    const onDown = () => (keys = false);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Tab' || e.key.startsWith('Arrow')) keys = true;
      if (e.key !== 'Enter' || e.shiftKey || e.defaultPrevented || e.isComposing) return;
      const el = e.target;
      const win = box.current?.closest('.sh-panel');
      if (!win || !(el instanceof HTMLElement) || !win.contains(el)) return;
      if (el.closest('input, textarea, [contenteditable="true"]')) return;
      if (keys && el.closest('button, a, [role="button"]')) return;
      e.preventDefault();
      finishRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const name = title ?? t('Когда');
  const head = count && count > 1 ? `${name} · ${nw(count, 'задача', 'задачи', 'задач')}` : name;

  return (
    <Sheet
      onClose={onClose}
      title={head}
      width={432}
      className="tdx-wsh"
      dirty={changed.length > 0}
      onSave={finish}
    >
      <div ref={box} className="tdx-wsh-in">
        <Instrument
          label={name}
          board={
            <div className="tdx-wsh-board" aria-live="polite">
              <b>{boardMain(draft, mix)}</b>
              <small>{boardSub(draft, load, mix, changed.includes('time'), remOwn)}</small>
            </div>
          }
          step={<DatePresets value={draft.date} today={ctx.today} onChange={(d) => changeDate(d ? setDate(draft, d, ctx) : clearDate(draft))} none={noneChip} />}
          dock={
            <Dock
              label={t('Когда')}
              items={items}
              active={page}
              onPick={(id) => setPage(id as WhenPage)}
              action={{ kind: 'text', label: t('Готово'), onClick: finish }}
            />
          }
          area={
            <FieldArea
              page={page}
              pages={{
                date: <DatePage draft={draft} ctx={ctx} onChange={changeDate} line={false} />,
                time: <TimePage draft={draft} ctx={ctx} onChange={changeTime} busy={busy} mixed={mix.includes('time')} />,
                rem: <ReminderShelf draft={draft} ctx={ctx} onChange={change} />,
                rep: <RepeatShelf draft={draft} ctx={ctx} onChange={change} />,
              }}
            />
          }
        />
      </div>
    </Sheet>
  );
}
