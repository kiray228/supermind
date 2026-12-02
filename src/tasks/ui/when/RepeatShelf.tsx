/**
 * Полка «Повтор»: частота (День · Будни · Неделя · Месяц · Год, «Не повторять» закреплено справа), «каждые N»,
 * дни недели, окончание (До даты… · N раз… · + месяц · + 3 месяца, «Всегда» закреплено) и итог в две строки
 * «Каждую неделю: вт, чт» / «Всего 10 раз, последний — 29 дек». «По будням до 30 ноя» — 4 касания
 * (Повтор → Будни → До даты… → 30). Черновик меняется только через when.ts (setRepeat, setRepeatEnd).
 * Месяц «до даты» и число повторов открываются поверх ближайшего родителя с position (на странице «Время» — всей).
 */
import { useRef, useState } from 'react';
import { CaretLeft } from '@phosphor-icons/react';
import { t, tn } from '../../../i18n/index';
import { hapticSelection } from '../../../ui/haptics';
import { useBack } from '../../../ui/overlay/back';
import { Button } from '../../../ui/kit/Button';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { Stepper } from '../../../ui/kit/Stepper';
import { DateGrid } from '../../../ui/kit/date/DateGrid';
import { weekdayShort } from '../../../ui/kit/date/label';
import { Keypad } from '../../../ui/kit/time/Keypad';
import { numberKey } from '../../../ui/kit/time/keypadCore';
import { useSlideIn } from '../../../ui/kit/time/useMotion';
import { usePress } from '../../../ui/kit/usePress';
import { addMonthsClamped, shortDate, type RepeatRule } from '../../model';
import { repeatError, setRepeat, setRepeatEnd, type WhenCtx, type WhenDraft } from '../../when';
import { repEnd, repShort } from './timeWords';
import '../../../ui/kit/time/time.css';

type Freq = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
const WORK = [1, 2, 3, 4, 5];
/** неделя с понедельника */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const isWork = (w?: number[]) => w?.length === 5 && WORK.every((x) => w.includes(x));
const freqOf = (r?: RepeatRule): Freq | undefined => (!r ? undefined : r.freq === 'weekly' && isWork(r.weekdays) ? 'weekdays' : r.freq);

const FREQS: { id: Freq; label: () => string }[] = [
  { id: 'daily', label: () => t('День@@repeat') },
  { id: 'weekdays', label: () => t('Будни') },
  { id: 'weekly', label: () => t('Неделя@@repeat') },
  { id: 'monthly', label: () => t('Месяц@@repeat') },
  { id: 'yearly', label: () => t('Год@@repeat') },
];

/** Сколько раз — по умолчанию */
const COUNT = 10;

export function RepeatShelf({ draft, ctx, onChange }: { draft: WhenDraft; ctx: WhenCtx; onChange(d: WhenDraft): void }) {
  const [sub, setSub] = useState<'until' | 'count' | null>(null);
  const r = draft.repeat;
  const kind = freqOf(r);
  const date = draft.date ?? ctx.today;

  const pick = (f: Freq) => {
    if (f === kind) return;
    const end = r ? { until: r.until, count: r.count } : {};
    const interval = r && f !== 'weekdays' ? r.interval : 1;
    const rule: RepeatRule =
      f === 'weekdays'
        ? { freq: 'weekly', interval: 1, weekdays: WORK, ...end }
        : f === 'weekly'
          ? { freq: 'weekly', interval, ...end }
          : { freq: f, interval, ...end };
    onChange(setRepeat(draft, rule, ctx));
  };
  const change = (patch: Partial<RepeatRule>) => r && onChange(setRepeat(draft, { ...r, ...patch }, ctx));
  const toggleDay = (wd: number) => {
    if (!r) return;
    const set = new Set(r.weekdays ?? []);
    if (set.has(wd)) {
      if (set.size === 1) return;
      set.delete(wd);
    } else set.add(wd);
    hapticSelection();
    change({ weekdays: [...set].sort() });
  };
  const plus = (n: number) => addMonthsClamped(date, n);
  const err = r && draft.date ? repeatError(r, draft.date) : null;

  return (
    <div className="kt-rep">
      <div className="kt-rep-row">
        <ChipRow
          label={t('Повтор')}
          pinned={
            <Chip selected={!r} onClick={() => onChange(setRepeat(draft, undefined, ctx))}>
              {t('Не повторять')}
            </Chip>
          }
        >
          {FREQS.map((f) => (
            <Chip key={f.id} selected={kind === f.id} onClick={() => pick(f.id)}>
              {f.label()}
            </Chip>
          ))}
        </ChipRow>
      </div>
      {!r ? (
        <p className="kt-rep-none">{t('Не повторяется')}</p>
      ) : (
        <>
          {r.freq === 'weekly' && (
            <div className="kt-rep-wd" role="group" aria-label={t('Дни недели')}>
              {WEEK.map((wd) => {
                const on = !!r.weekdays?.includes(wd);
                return (
                  <DayKey key={wd} on={on} onClick={() => toggleDay(wd)}>
                    {weekdayShort(wd)}
                  </DayKey>
                );
              })}
            </div>
          )}
          <div className="kt-rep-mid">
            <Stepper label={t('Каждые')} value={r.interval || 1} min={1} max={99} onChange={(interval) => change({ interval })} />
            <div className={`kt-rep-sum${err ? ' is-bad' : ''}`} aria-live="polite">
              <span>{repShort(r)}</span>
              <span>{err ? t('Проверьте окончание повтора') : repEnd(r, draft.date)}</span>
            </div>
          </div>
          <div className="kt-rep-row">
            <ChipRow
              label={t('Окончание')}
              pinned={
                <Chip selected={!r.until && !r.count} onClick={() => onChange(setRepeatEnd(draft, null))}>
                  {t('Всегда')}
                </Chip>
              }
            >
              {r.until ? (
                <Chip kind="value" onClick={() => setSub('until')} onClear={() => onChange(setRepeatEnd(draft, null))}>
                  {t('до {date}@@repeat', { date: shortDate(r.until) })}
                </Chip>
              ) : (
                <Chip onClick={() => setSub('until')}>{t('До даты…')}</Chip>
              )}
              {r.count ? (
                <Chip kind="value" onClick={() => setSub('count')} onClear={() => onChange(setRepeatEnd(draft, null))}>
                  {`${r.count} ${tn(r.count, 'раз', 'раза', 'раз')}`}
                </Chip>
              ) : (
                <Chip onClick={() => setSub('count')}>{t('N раз…')}</Chip>
              )}
              <Chip selected={r.until === plus(1)} onClick={() => onChange(setRepeatEnd(draft, { until: plus(1) }))}>
                {t('+ месяц')}
              </Chip>
              <Chip selected={r.until === plus(3)} onClick={() => onChange(setRepeatEnd(draft, { until: plus(3) }))}>
                {t('+ 3 месяца')}
              </Chip>
            </ChipRow>
          </div>
        </>
      )}
      {sub === 'until' && r && (
        <Until
          value={r.until}
          today={ctx.today}
          min={date}
          onBack={() => setSub(null)}
          onPick={(until) => {
            onChange(setRepeatEnd(draft, { until }));
            setSub(null);
          }}
        />
      )}
      {sub === 'count' && r && (
        <Count
          value={r.count}
          onBack={() => setSub(null)}
          onPick={(count) => {
            onChange(setRepeatEnd(draft, { count }));
            setSub(null);
          }}
        />
      )}
    </div>
  );
}

/** Последний день повтора: месяц на всю страницу, касание дня — выбрано и назад */
function Until({ value, today, min, onBack, onPick }: { value?: string; today: string; min: string; onBack(): void; onPick(d: string): void }) {
  const ref = useSlideIn<HTMLDivElement>();
  // Escape и «назад» — к полке, а не закрыть окно
  useBack(ref, true, onBack);
  return (
    <div ref={ref} className="kt-tp-cover kt-tp-until" role="group" aria-label={t('До какого дня повторять')}>
      <button type="button" className="kt-tp-back" aria-label={t('Назад')} onClick={onBack}>
        <CaretLeft size={22} weight="bold" />
      </button>
      <DateGrid value={value} today={today} min={min} month={value ?? min} label={t('До какого дня повторять')} onChange={(d) => (d ? onPick(d) : onBack())} />
    </div>
  );
}

/** Сколько раз: цифровой блок */
function Count({ value, onBack, onPick }: { value?: number; onBack(): void; onPick(n: number): void }) {
  const ref = useSlideIn<HTMLDivElement>();
  useBack(ref, true, onBack);
  const [s, setS] = useState(value ? String(value) : '');
  const head = useRef<HTMLSpanElement>(null);
  return (
    <div ref={ref} className="kt-tp-cover" role="group" aria-label={t('Сколько раз повторить')}>
      <div className="kt-tp-cover-head">
        <button type="button" className="kt-tp-back" aria-label={t('Назад')} onClick={onBack}>
          <CaretLeft size={22} weight="bold" />
        </button>
        <span ref={head} className="kt-tp-cover-title">
          {s || <em>{COUNT}</em>}
          <small>{t('раз и закончить')}</small>
        </span>
        <Button kind="primary" size="m" onClick={() => onPick(Number(s) || COUNT)}>
          {t('Готово')}
        </Button>
      </div>
      <Keypad layout="number" onKey={(k) => setS((x) => numberKey(x, k, 999))} />
    </div>
  );
}

/** Кружок дня недели (44): выбранный — оттенок и риска */
function DayKey({ on, onClick, children }: { on: boolean; onClick(): void; children: string }) {
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>();
  return (
    <button ref={ref} type="button" className={`kt-rep-day${on ? ' on' : ''}`} aria-pressed={on} onPointerDown={onPointerDown} onClickCapture={onClickCapture} onClick={onClick}>
      {children}
    </button>
  );
}
