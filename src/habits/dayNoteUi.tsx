/** Запись к отметке привычки: окно «пара слов» и лента записей в карточке привычки (с линией, если в записях есть числа) */
import { useMemo, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { Check, Snowflake } from '@phosphor-icons/react';
import type { Habit, PlannerData } from '../types';
import { Sheet } from '../ui/sheet/Sheet';
import { Field } from '../ui/kit/Field';
import { fromYmd } from '../utils/mapTasks';
import { t } from '../i18n/index';
import { DAY_NOTE_MAX, noteLog, noteSeries, numText, type NoteSeries } from './dayNotes';
import { doneOn, frozenOn, isQuit } from './model';
import { slipOn } from './quit';
import { dayLong } from './quitText';
import './dayNotes.css';

type Days = PlannerData['days'];

export function HabitNoteSheet({ h, ymd, today, value, onSave, onClose }: { h: Habit; ymd: string; today: string; value: string; onSave: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState(value);
  const dirty = text.trim() !== value.trim();
  const save = () => {
    if (dirty) onSave(text);
    onClose();
  };
  return (
    <Sheet
      title={`${h.icon ?? '🔥'} ${h.name}`}
      width={440}
      onClose={onClose}
      dirty={dirty}
      onSave={save}
      secondary={
        value
          ? {
              label: t('Удалить'),
              danger: true,
              onClick: () => {
                onSave('');
                onClose();
              },
            }
          : undefined
      }
      primary={{ label: t('Сохранить'), onClick: save, disabled: !dirty }}
    >
      <Field
        multiline
        autoFocus
        label={ymd === today ? t('Запись за сегодня') : t('Запись за {date}', { date: dayLong(ymd) })}
        value={text}
        maxLength={DAY_NOTE_MAX}
        placeholder={isQuit(h) ? t('Например: тянуло после обеда, прошёлся') : t('Например: 3 × 15, 40 кг или 5,2 км')}
        hint={isQuit(h) ? undefined : t('Напишете число — в карточке привычки появится график.')}
        onChange={setText}
      />
    </Sheet>
  );
}

/** Сколько записей видно сразу */
const SHOWN = 5;

/** Лента записей; нет ни одной — ничего не занимает */
export function HabitNotes({ h, days, today, onEdit }: { h: Habit; days: Days; today: string; onEdit: (ymd: string) => void }) {
  const log = useMemo(() => noteLog(days, h.id), [days, h.id]);
  const series = useMemo(() => noteSeries(days, h.id), [days, h.id]);
  const [all, setAll] = useState(false);
  if (!log.length) return null;
  return (
    <section className="hn">
      <h3 className="hn-title">{t('Записи')}</h3>
      {series && <NumLine s={series} />}
      <div className="hn-list">
        {(all ? log : log.slice(0, SHOWN)).map((x) => (
          <button key={x.ymd} type="button" className="hn-row" onClick={() => onEdit(x.ymd)}>
            <span className="hn-mark">{isQuit(h) ? slipOn(days[x.ymd], h) && '💔' : doneOn(days, h, x.ymd) ? <Check size={14} weight="bold" /> : frozenOn(days, h, x.ymd) && <Snowflake size={14} weight="bold" />}</span>
            <span className="hn-text">{x.text}</span>
            <span className="hn-date">{x.ymd === today ? t('Сегодня') : dayLong(x.ymd)}</span>
          </button>
        ))}
      </div>
      {!all && log.length > SHOWN && (
        <button type="button" className="hn-more" onClick={() => setAll(true)}>
          {t('Показать все: {n}', { n: log.length })}
        </button>
      )}
    </section>
  );
}

/** Числа из записей по дням. Палец или мышь по линии — значение того дня */
function NumLine({ s }: { s: NoteSeries }) {
  const [at, setAt] = useState<number | null>(null);
  const { points, unit } = s;
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const t0 = fromYmd(points[0].ymd).getTime();
  const span = fromYmd(points[points.length - 1].ymd).getTime() - t0 || 1;
  const xy = points.map((p) => ({ x: ((fromYmd(p.ymd).getTime() - t0) / span) * 100, y: hi === lo ? 50 : 100 - ((p.v - lo) / (hi - lo)) * 100 }));
  const cur = Math.min(at ?? points.length - 1, points.length - 1);
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    setAt(xy.reduce((b, p, i) => (Math.abs(p.x - x) < Math.abs(xy[b].x - x) ? i : b), 0));
  };
  return (
    <div className="hn-chart">
      <div className="hn-chart-head" aria-live="polite">
        <b>{numText(points[cur].v, unit)}</b>
        <span>{dayLong(points[cur].ymd)}</span>
        {hi > lo && <span className="hn-range">{t('от {a} до {b}', { a: numText(lo), b: numText(hi, unit) })}</span>}
      </div>
      <div className="hn-plot" data-no-drag="" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)}>
        <div className="hn-area">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={xy.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')} vectorEffect="non-scaling-stroke" />
          </svg>
          {at !== null && <i className="hn-cross" style={{ left: `${xy[cur].x}%` }} />}
          <i className="hn-dot" style={{ left: `${xy[cur].x}%`, top: `${xy[cur].y}%` } as CSSProperties} />
        </div>
      </div>
    </div>
  );
}
