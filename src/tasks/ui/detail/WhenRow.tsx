/**
 * Строка «когда» окна задачи (design-final §6): [день + «ср, 25 ноября»] [время «15:00–17:00» + напоминание] [×].
 * Половина с заданным значением — оттенок акцента, раскрытая — ещё и контур метки. «×» снимает всё «когда».
 * Касание дня раскрывает месяц прямо под строкой, касание времени — ленту и полки. Повторное касание сворачивает.
 * Раскрытие: страница проявляется на месте, всё, что ниже (rest), доезжает пружиной move — без рывка.
 */
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Bell, Repeat, X } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { fmtDate } from '../../../i18n/dates';
import { hapticSelection } from '../../../ui/haptics';
import { motionLevel, track, type Track } from '../../../ui/motion/motion';
import { usePress } from '../../../ui/kit/usePress';
import { dayLabel, durationLabel, minutesOf, timeOf } from '../../model';
import type { BusyInterval, WhenCtx, WhenDraft } from '../../when';
import { DatePage } from '../when/DatePage';
import { TimePage } from '../when/TimePage';
import { remsShort } from '../when/timeWords';

export type WhenSlot = 'date' | 'time' | null;

const at = (d: string) => new Date(`${d}T12:00:00`);

/** «15:00–17:00» */
function timeSpan(d: Pick<WhenDraft, 'time' | 'duration'>): string {
  if (!d.time) return t('Весь день');
  return d.duration ? `${d.time}–${timeOf(minutesOf(d.time) + d.duration)}` : d.time;
}

/** Раскрытое не уместилось над доком (маленький экран) — докрутить окно, но строку «когда» не прятать */
function bringIntoView(pane: HTMLElement, row: HTMLElement | null) {
  const body = pane.closest<HTMLElement>('.sh-body');
  if (!body || !row) return;
  const b = body.getBoundingClientRect();
  const by = Math.min(pane.getBoundingClientRect().bottom + 12 - b.bottom, row.getBoundingClientRect().top - b.top - 4);
  if (by > 1) body.scrollBy({ top: by, behavior: motionLevel() === 'full' ? 'smooth' : 'auto' });
}

function Half(p: { on: boolean; set: boolean; label: string; main: ReactNode; sub: ReactNode; onClick(): void; warn?: boolean }) {
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>();
  return (
    <button
      ref={ref}
      type="button"
      className={'tdx-wh' + (p.set ? ' is-set' : '') + (p.on ? ' is-open' : '') + (p.warn ? ' is-warn' : '')}
      aria-expanded={p.on}
      aria-label={p.label}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onClick={p.onClick}
    >
      <b>{p.main}</b>
      <small>{p.sub}</small>
    </button>
  );
}

export function WhenRow({ draft, ctx, slot, onSlot, onChange, onClear, busy, overdue, rest, keepDate }: {
  draft: WhenDraft;
  ctx: WhenCtx;
  slot: WhenSlot;
  onSlot(s: WhenSlot): void;
  onChange(d: WhenDraft): void;
  /** «×»: снять дату, время, напоминания и повтор */
  onClear(): void;
  busy: BusyInterval[];
  overdue?: boolean;
  /** дату убрать нельзя (событие: без даты его некуда поставить) — «×» нет */
  keepDate?: boolean;
  /** то, что ниже раскрытия: доезжает пружиной */
  rest: RefObject<HTMLElement | null>;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const show = useRef<Track<{ o: number; y: number }>>(null);
  const was = useRef<WhenSlot>(slot);
  const restTop = useRef<number | null>(null);
  const restTr = useRef<Track<{ y: number }>>(null);

  // раскрытие: страница проявляется сверху вниз, всё ниже едет со старого места (FLIP по offsetTop)
  useLayoutEffect(() => {
    const el = rest.current;
    if (el) {
      restTr.current ??= track({ y: 0 }, [{ el, css: (v) => ({ transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none' }) }]);
      const now = el.offsetTop;
      const old = restTop.current;
      restTop.current = now;
      if (old !== null && Math.abs(old - now) > 0.5) {
        const v = restTr.current.shift({ y: old - now });
        void restTr.current.go({ y: 0 }, 'move', { velocity: v }).then((ok) => ok && rest.current && (restTop.current = rest.current.offsetTop));
      }
    }
    const p = pane.current;
    const from = was.current;
    was.current = slot;
    if (!p || !slot) return;
    show.current ??= track({ o: 1, y: 0 }, [{ el: p, css: (v) => ({ opacity: String(Math.min(1, Math.max(0, v.o))), transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none' }) }]);
    if (from === slot) return;
    show.current.set({ o: 0, y: from ? 0 : -14 });
    void show.current.go({ o: 1, y: 0 }, 'move', { fade: 'in' });
    requestAnimationFrame(() => pane.current && bringIntoView(pane.current, row.current));
  }, [slot, rest]);

  // высота над rest могла смениться без раскрытия (выросло название) — помнить новое место
  useLayoutEffect(() => {
    if (rest.current && !restTr.current?.moving) restTop.current = rest.current.offsetTop;
  });

  const toggle = (s: Exclude<WhenSlot, null>) => {
    hapticSelection();
    // место «ниже» до раскрытия: при первом показе окна ссылка на него появляется позже эффектов строки
    if (rest.current) restTop.current = rest.current.offsetTop;
    onSlot(slot === s ? null : s);
  };

  const timed = !!draft.time;
  const dayMain = draft.date ? dayLabel(draft.date, ctx.today) : t('Без даты');
  const daySub = draft.date ? fmtDate(at(draft.date), { weekday: 'short', day: 'numeric', month: 'long' }) : t('выбрать день');
  const rem = draft.reminders.length ? remsShort(draft.reminders, timed) : '';
  const timeSub = !draft.date ? t('указать время') : rem ? (
    <>
      <Bell weight="fill" aria-hidden="true" /> {rem}
    </>
  ) : timed && draft.duration ? (
    durationLabel(draft.duration)
  ) : (
    t('без напоминания')
  );

  return (
    <>
      <div ref={row} className="tdx-when" role="group" aria-label={t('Когда')}>
        <Half
          on={slot === 'date'}
          set={!!draft.date}
          warn={overdue}
          label={`${t('Дата')}: ${draft.date ? fmtDate(at(draft.date), { weekday: 'long', day: 'numeric', month: 'long' }) : t('Без даты')}`}
          main={
            <>
              {dayMain}
              {draft.repeat && <Repeat className="tdx-wh-rep" weight="bold" aria-label={t('Повтор')} />}
            </>
          }
          sub={daySub}
          onClick={() => toggle('date')}
        />
        <Half
          on={slot === 'time'}
          set={timed}
          label={`${t('Время')}: ${timeSpan(draft)}${rem ? `, ${t('Напомнить')}: ${rem}` : ''}`}
          main={timed ? timeSpan(draft) : t('Весь день')}
          sub={timeSub}
          onClick={() => toggle('time')}
        />
        <button
          type="button"
          className="tdx-wh-x"
          aria-label={t('Убрать дату, время и повтор')}
          disabled={!draft.date || keepDate}
          onClick={() => {
            hapticSelection();
            onClear();
          }}
        >
          <X weight="bold" />
        </button>
      </div>
      {slot && (
        <div ref={pane} className={`tdx-slot is-${slot}`}>
          {slot === 'date' ? (
            <DatePage draft={draft} ctx={ctx} onChange={onChange} line={false} />
          ) : (
            <TimePage draft={draft} ctx={ctx} onChange={onChange} busy={busy} />
          )}
        </div>
      )}
    </>
  );
}
