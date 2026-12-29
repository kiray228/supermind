/** Общие части графика смен: буква дня и сетка дней (предпросмотр и месяц) */
import type { CSSProperties } from 'react';
import { longDate, WD_SHORT } from '../../tasks/model';
import { addDaysYmd, fromYmd, todayYmd } from '../../utils/mapTasks';
import { cx } from '../../ui/kit/cx';
import type { ShiftBook, ShiftCode } from '../model';
import { shiftOn } from '../model';
import { dayStateText, kindLetter, markOf } from '../text';
import './shifts.css';

/** Цвет графика — для всего, что внутри (--sc) */
export const planColor = (color: string) => ({ '--sc': color }) as CSSProperties;

/** Плитка с буквой: день — светлая, ночь — тёмная, сутки — тёмная со светлым углом, отпуск и больничный — серые */
export function ShiftMark({ kind, className }: { kind: ShiftCode | 'vac' | 'sick'; className?: string }) {
  return (
    <i className={cx('shf-mark', className)} data-k={kind} aria-hidden="true">
      {kindLetter(kind)}
    </i>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** Недели с понедельника from: у каждого дня число, буква и цвет смены. onPick — дни нажимаются */
export function ShiftGrid({ book, from, weeks, month, onPick, label }: { book: ShiftBook; from: string; weeks: number; /** «2026-07»: дни других месяцев бледные */ month?: string; onPick?: (date: string) => void; label: string }) {
  const today = todayYmd();
  return (
    <div className="shf-grid" style={planColor(book.color)} role="group" aria-label={label}>
      <div className="shf-week shf-wd" aria-hidden="true">
        {WEEK.map((d) => (
          <span key={d}>{WD_SHORT[d]}</span>
        ))}
      </div>
      {Array.from({ length: weeks }, (_, w) => (
        <div key={w} className="shf-week">
          {WEEK.map((_, i) => {
            const date = addDaysYmd(from, w * 7 + i);
            const s = shiftOn(book, date);
            const k = markOf(s);
            const cls = cx('shf-day', month && !date.startsWith(month) && 'is-out', date === today && 'is-today', !month && date < today && 'is-past', s.changed && 'is-own', s.state === 'none' && 'is-none');
            const inner = (
              <>
                <b>{fromYmd(date).getDate()}</b>
                <span>{k ? kindLetter(k) : ''}</span>
              </>
            );
            return onPick ? (
              <button key={date} type="button" className={cls} data-k={k ?? undefined} onClick={() => onPick(date)} aria-label={[longDate(date), dayStateText(s)].filter(Boolean).join(': ')} aria-current={date === today ? 'date' : undefined}>
                {inner}
              </button>
            ) : (
              <span key={date} className={cls} data-k={k ?? undefined}>
                {inner}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
