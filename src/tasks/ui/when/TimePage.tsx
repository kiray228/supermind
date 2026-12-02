/**
 * Страница «Время» инструмента (быстрый ввод, окно задачи), поле 318+ без прокрутки:
 * цифры «17:00 — 18:30» → итог словами («1 ч 30 мин · свободно до 19:00» или накладка + «Сдвинуть на …») →
 * обзор дня 0–24 → лента → быстрые варианты («Весь день» закреплён) → «Напомнить | Повтор» (полки на месте).
 * Вторым касанием цифр — цифровой блок. Черновик меняется только через when.ts.
 * busy — занятое время дня задачи (без неё самой); дата не выбрана — занятость сегодняшнего дня.
 * mixed — у нескольких задач разное время (массовая правка): табло «разное время», ни один вариант не выбран.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Alarm, Bell, Clock, Repeat, X } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { hapticSelection, hapticWarn } from '../../../ui/haptics';
import { useBack } from '../../../ui/overlay/back';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { DayOverview } from '../../../ui/kit/time/DayOverview';
import { Keypad } from '../../../ui/kit/time/Keypad';
import { keyOf, timeKey, timeStart, type TimeState } from '../../../ui/kit/time/keypadCore';
import { TimeDigits } from '../../../ui/kit/time/TimeDigits';
import { TimeTape } from '../../../ui/kit/time/TimeTape';
import { clashMinutes, firstFreeTime, freeNear, freeSlot, hm, nextBusy, overlaps, searchFrom, type Busy } from '../../../ui/kit/time/tape';
import { useSlideIn } from '../../../ui/kit/time/useMotion';
import { usePress } from '../../../ui/kit/usePress';
import { durationLabel, minutesOf } from '../../model';
import { clearTime, pickQuickTime, quickTimes, setDuration, setEnd, setReminders, setRepeat, setTime, type QuickTime, type WhenCtx, type WhenDraft } from '../../when';
import { ReminderShelf } from './ReminderShelf';
import { RepeatShelf } from './RepeatShelf';
import { durChip, remShort, remsShort, repShort } from './timeWords';
import '../../../ui/kit/time/time.css';

type End = 'start' | 'end';
type View = 'tape' | 'keys' | 'rem' | 'rep';

/** Без длительности дело в календаре занимает полчаса: столько ищем свободного */
const POINT = 30;
const DURS = [15, 30, 60, 90, 120];
/** набрано четыре цифры — показать их и применить */
const APPLY_MS = 140;

/** «9:00» без ведущего нуля — для подписей вариантов */
const short = (s: string) => s.replace(/^0(\d)/, '$1');

function quickLabel(q: QuickTime): ReactNode {
  if (q.id === 'hour') return t('Через час');
  const name = q.id === 'morning' ? t('Утром') : q.id === 'day' ? t('Днём') : t('Вечером');
  return (
    <>
      {name} <b>{short(q.time)}</b>
    </>
  );
}

export function TimePage({ draft, ctx, onChange, busy, mixed }: { draft: WhenDraft; ctx: WhenCtx; onChange(d: WhenDraft): void; busy: Busy[]; mixed?: boolean }) {
  const hasTime = !!draft.time;
  const start = hasTime ? minutesOf(draft.time!) : undefined;
  const dur = draft.duration ?? 0;
  const isToday = (draft.date ?? ctx.today) === ctx.today;
  const now = isToday ? ctx.now : undefined;
  const need = dur || POINT;

  const [active, setActive] = useState<End>('start');
  const [view, setView] = useState<View>('tape');
  const [typing, setTyping] = useState<TimeState | null>(null);
  const [shake, setShake] = useState(0);
  const act: End = hasTime ? active : 'start';
  // разное время у задач: «Весь день» ещё не выбран
  const many = !!mixed && !hasTime;

  // итог не уместился в строку — обзор дня теряет подписи часов, страница остаётся без прокрутки
  const top = useRef<HTMLDivElement>(null);
  const [sum2, setSum2] = useState(false);
  useLayoutEffect(() => {
    const el = top.current;
    if (!el) return;
    const check = () => setSum2((el.querySelector('.kt-tp-sum')?.getBoundingClientRect().height ?? 0) > 30);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const live = useRef({ draft, ctx, onChange, act });
  useLayoutEffect(() => {
    live.current = { draft, ctx, onChange, act };
  });

  /** Новое начало и длительность (лента, каретка, обзор, «Сдвинуть»): начало — setTime, длительность — setDuration */
  const setSpan = useCallback((v: { start: number; dur: number }) => {
    const { draft: d0, ctx: c, onChange: on } = live.current;
    let d = d0;
    if (!d0.time || v.start !== minutesOf(d0.time)) d = setTime(d, hm(v.start), c);
    // время только появилось — длительность та, что была до «весь день» (её вернул setTime)
    if (d0.time && v.dur !== (d.duration ?? 0)) d = setDuration(d, v.dur || undefined);
    live.current.draft = d;
    on(d);
  }, []);
  const pickStart = useCallback((m: number) => setSpan({ start: m, dur: live.current.draft.duration ?? 0 }), [setSpan]);

  /** Предложение для «Указать время» и для ленты, пока время не выбрано */
  const suggest = useMemo(() => firstFreeTime(busy, need, isToday, ctx.now), [busy, need, isToday, ctx.now]);
  const free = useMemo(() => freeSlot(busy, need, searchFrom(isToday, ctx.now)), [busy, need, isToday, ctx.now]);

  // ---------- набор цифрами ----------
  const closeKeys = () => {
    setTyping(null);
    setView('tape');
  };
  const applyTyped = (s: TimeState) => {
    const { draft: d0, ctx: c, onChange: on, act: a } = live.current;
    if (s.minutes === undefined) return closeKeys();
    on(a === 'start' || !d0.time ? setTime(d0, hm(s.minutes), c) : setEnd(d0, hm(s.minutes)));
    closeKeys();
  };
  const openKeys = (first?: string) => {
    hapticSelection();
    setView('keys');
    setTyping(first ? timeKey(timeStart(), first) : timeStart());
  };
  const press = (k: string) => {
    const s = timeKey(typing ?? timeStart(), k);
    if (s.bad) {
      hapticWarn();
      setShake((n) => n + 1);
      return;
    }
    setTyping(s);
  };
  // четыре цифры — применить сразу (после короткого показа)
  useEffect(() => {
    if (!typing?.done) return;
    const id = setTimeout(() => applyTyped(typing), APPLY_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyTyped читает свежий черновик из live
  }, [typing]);
  // Escape и «назад» с цифрового блока и полок — к ленте, не закрывая окно
  const box = useRef<HTMLDivElement>(null);
  useBack(box, view !== 'tape', () => (view === 'keys' ? closeKeys() : setView('tape')));
  // компьютер: цифры, «:», ⌫ с клавиатуры; Enter — применить
  useEffect(() => {
    if (view !== 'keys') return;
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (typing) applyTyped(typing);
        else closeKeys();
        return;
      }
      const k = keyOf(e.key);
      if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      press(k);
    };
    addEventListener('keydown', on, true);
    return () => removeEventListener('keydown', on, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- обработчик пересоздаётся с набором
  }, [view, typing]);
  const typeDigit = (e: KeyboardEvent<HTMLDivElement>) => {
    if (view !== 'tape' || !/^\d$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    openKeys(e.key);
  };

  const toggleShelf = (v: 'rem' | 'rep') => {
    hapticSelection();
    setTyping(null);
    setView(view === v ? 'tape' : v);
  };
  const allDay = () => {
    setActive('start');
    onChange(clearTime(draft, ctx));
  };

  // ---------- итог словами ----------
  let sum: ReactNode;
  if (start === undefined) sum = <div className="kt-tp-sum is-idle"><span className="kt-tp-rest">{view === 'tape' ? t('Потяните ленту, чтобы выбрать время') : ''}</span></div>;
  else if (view === 'keys') sum = <div className="kt-tp-sum is-idle"><span className="kt-tp-rest">{act === 'start' ? t('Наберите начало: часы и минуты') : t('Наберите конец: часы и минуты')}</span></div>;
  else {
    const end = start + dur;
    const hit = dur ? overlaps(busy, start, end) : busy.filter((b) => b.start <= start && b.end > start);
    if (hit.length) {
      const to = freeNear(busy, start, need, isToday ? searchFrom(true, ctx.now) : 0);
      const more = hit.length > 1 ? ` ${t('и ещё {n}', { n: hit.length - 1 })}` : '';
      sum = (
        <div className="kt-tp-sum is-warn" role="status">
          <i aria-hidden="true" />
          <b>{dur ? `${t('накладка {d}', { d: durationLabel(clashMinutes(busy, start, end)) })}:` : `${t('занято')}:`}</b>
          <span className="kt-tp-rest">
            {hit[0].title}
            {more}
          </span>
          {to !== undefined && to !== start && (
            <MoveButton onClick={() => (hapticSelection(), setSpan({ start: to, dur }))}>{t('Сдвинуть на {time}', { time: hm(to) })}</MoveButton>
          )}
        </div>
      );
    } else {
      const next = nextBusy(busy, dur ? end : start);
      const rest = end > 1440 ? t('закончится завтра в {time}', { time: hm(end) }) : next ? t('свободно до {time}, {title}', { time: hm(next.start), title: next.title }) : t('свободно до конца дня');
      sum = (
        <div className="kt-tp-sum" role="status">
          <i aria-hidden="true" />
          {dur > 0 && (
            <button type="button" className="kt-tp-dur" onClick={() => (hapticSelection(), setActive('end'))}>
              {durationLabel(dur)}
            </button>
          )}
          <span className="kt-tp-rest">
            {dur > 0 && '· '}
            {rest}
          </span>
        </div>
      );
    }
  }

  // ---------- быстрые варианты ----------
  const chips =
    act === 'end' ? (
      <ChipRow
        label={t('Длительность')}
        pinned={
          <Chip selected={!dur} onClick={() => onChange(setDuration(draft, undefined))}>
            {t('Без длительности')}
          </Chip>
        }
      >
        {DURS.map((m) => (
          <Chip key={m} selected={dur === m} onClick={() => onChange(setDuration(draft, m))}>
            {durChip(m)}
          </Chip>
        ))}
      </ChipRow>
    ) : (
      <ChipRow
        label={t('Быстрый выбор времени')}
        pinned={
          <Chip selected={!hasTime && !many} onClick={allDay}>
            {t('Весь день')}
          </Chip>
        }
      >
        {free !== undefined && (
          <Chip selected={start === free} onClick={() => setSpan({ start: free, dur })}>
            {t('Свободно')} <b>{short(hm(free))}</b>
          </Chip>
        )}
        {quickTimes(draft, ctx).map((q) => (
          <Chip key={q.id} selected={draft.time === q.time && (q.id !== 'hour' || draft.date === q.date)} onClick={() => onChange(pickQuickTime(draft, q, ctx))}>
            {quickLabel(q)}
          </Chip>
        ))}
      </ChipRow>
    );

  return (
    <div ref={box} className={`kt-tp${sum2 ? ' is-sum2' : ''}`} onKeyDown={typeDigit}>
      <div ref={top} className="kt-tp-top">
        {start === undefined ? (
          <div className="kt-tp-idle">
            <span className="kt-tp-allday">{many ? t('разное время') : t('Весь день')}</span>
            <Chip icon={<Clock />} onClick={() => onChange(setTime(draft, hm(suggest), ctx))}>
              {t('Указать время')}
            </Chip>
          </div>
        ) : (
          <TimeDigits
            start={start}
            end={dur ? start + dur : undefined}
            active={act}
            onActive={(a) => {
              setActive(a);
              if (view === 'keys') closeKeys();
            }}
            onType={() => (view === 'keys' ? (typing ? applyTyped(typing) : closeKeys()) : openKeys())}
            text={view === 'keys' ? typing?.text : undefined}
            shake={shake}
          />
        )}
        {sum}
      </div>
      <div className="kt-tp-body">
        {view === 'tape' && (
          <div className="kt-tp-view">
            <DayOverview start={start} dur={dur} busy={busy} now={now} onPickStart={pickStart} />
            <TimeTape
              start={start ?? suggest}
              dur={dur}
              active={act}
              single={!hasTime}
              busy={busy}
              now={now}
              label={t('Время')}
              onChange={setSpan}
              onActive={(a) => (hapticSelection(), setActive(a))}
            />
            <div className="kt-tp-chips">{chips}</div>
          </div>
        )}
        {view === 'keys' && (
          <div className="kt-tp-keys">
            <Keypad layout="time" onKey={press} />
          </div>
        )}
        {view === 'rem' && (
          <Shelf>
            <ReminderShelf draft={draft} ctx={ctx} onChange={onChange} />
          </Shelf>
        )}
        {view === 'rep' && (
          <Shelf>
            <RepeatShelf draft={draft} ctx={ctx} onChange={onChange} />
          </Shelf>
        )}
      </div>
      {view !== 'keys' && (
        <div className="kt-tp-rows">
          <ShelfButton
            icon={draft.alarm ? <Alarm /> : <Bell />}
            label={t('Напомнить')}
            value={draft.reminders.length ? remShort(draft.reminders[0], hasTime) : ''}
            more={draft.reminders.length - 1}
            aria={remsShort(draft.reminders, hasTime)}
            open={view === 'rem'}
            disabled={!draft.date}
            onClick={() => toggleShelf('rem')}
            onClear={() => onChange(setReminders(draft, []))}
          />
          <ShelfButton
            icon={<Repeat />}
            label={t('Повтор')}
            value={draft.repeat ? repShort(draft.repeat) : ''}
            open={view === 'rep'}
            onClick={() => toggleShelf('rep')}
            onClear={() => onChange(setRepeat(draft, undefined, ctx))}
          />
        </div>
      )}
    </div>
  );
}

/** Полка поднимается на место ленты: верх страницы стоит, низ стоит */
function Shelf({ children }: { children: ReactNode }) {
  const ref = useSlideIn<HTMLDivElement>(18, 'y');
  return (
    <div ref={ref} className="kt-tp-view">
      {children}
    </div>
  );
}

/** Кнопка полки: «Напомнить» / «За 10 мин +1» — длинное значение обрезается, «+N» остаётся */
function ShelfButton(p: { icon: ReactNode; label: string; value: string; more?: number; aria?: string; open: boolean; disabled?: boolean; onClick(): void; onClear(): void }) {
  const set = !!p.value;
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>({ disabled: p.disabled });
  return (
    <div className={`kt-tp-shb${set ? ' is-set' : ''}${p.open ? ' is-open' : ''}`}>
      <button
        ref={ref}
        type="button"
        className="kt-tp-shb-main"
        aria-expanded={p.open}
        aria-label={set ? `${p.label}: ${p.aria ?? p.value}` : p.label}
        disabled={p.disabled}
        onPointerDown={onPointerDown}
        onClickCapture={onClickCapture}
        onClick={p.onClick}
      >
        {set && <u aria-hidden="true" />}
        {p.icon}
        <span>{set ? p.value : p.label}</span>
        {set && !!p.more && p.more > 0 && <b aria-hidden="true">+{p.more}</b>}
      </button>
      {set && (
        <button type="button" className="kt-tp-shb-x" aria-label={`${t('Убрать')}: ${p.label}`} onClick={() => (hapticSelection(), p.onClear())}>
          <X size={15} weight="bold" />
        </button>
      )}
    </div>
  );
}

/** «Сдвинуть на 17:00» в итоге: зона 44 при высоте 28 */
function MoveButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" className="kt-tp-move" onPointerDown={onPointerDown} onClickCapture={onClickCapture} onClick={onClick}>
      {children}
    </button>
  );
}
