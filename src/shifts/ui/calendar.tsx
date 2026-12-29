/** Смены в календаре и на «Сегодня»: заливка и буква дня, пилюля в заголовке, полоса по часам, строка дня */
import type { CSSProperties } from 'react';
import { t } from '../../i18n/index';
import { endText, piecesOn, shiftOn, hoursText, type ShiftBook, type ShiftCode } from '../model';
import { dayLine, kindLetter, kindName, markOf } from '../text';
import { CaretRight } from '../../ui/dirIcons';
import { planColor, ShiftMark } from './parts';
import { openShiftDay, openShifts } from './state';
import './shifts.css';

type Kind = ShiftCode | 'vac' | 'sick';
/** Насколько густая заливка дня: ночь темнее дня, отпуск без заливки */
const TINT: Partial<Record<Kind, number>> = { d: 15, e: 22, f: 28, n: 34 };

export interface CellShifts {
  marks: { id: string; k: Kind; color: string }[];
  /** заливка клетки: графиков несколько — по полосе на каждый */
  style?: CSSProperties;
}
/** Что показать в клетке дня (месяц календаря, неделя и месяц «Сегодня») */
export function cellShifts(books: ShiftBook[], date: string): CellShifts {
  const marks: CellShifts['marks'] = [];
  for (const b of books) {
    const k = markOf(shiftOn(b, date));
    if (k) marks.push({ id: b.id, k, color: b.color });
  }
  const tints = marks.filter((m) => TINT[m.k]).map((m) => `color-mix(in srgb, ${m.color} ${TINT[m.k]}%, transparent)`);
  if (!tints.length) return { marks };
  const step = 100 / tints.length;
  return { marks, style: { backgroundImage: `linear-gradient(90deg, ${tints.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(', ')})` } };
}

/** Буквы смен в клетке: до трёх графиков */
export function CellMarks({ marks, className }: { marks: CellShifts['marks']; className?: string }) {
  return marks.slice(0, 3).map((m) => (
    <em key={m.id} className={`shf-let${className ? ` ${className}` : ''}`} data-k={m.k} style={planColor(m.color)} aria-hidden="true">
      {kindLetter(m.k)}
    </em>
  ));
}
/** «смена: Дневная» — для диктора в клетке дня */
export const cellShiftsText = (marks: CellShifts['marks']) => marks.map((m) => kindName(m.k)).join(', ');

/** День графика коротко: «08:00–20:00», «до 08:00 · Выходной», «Отпуск» */
function pill(b: ShiftBook, date: string): { k: Kind; text: string; busy: boolean } | null {
  const s = shiftOn(b, date);
  const tail = piecesOn(b, date).find((p) => p.tail);
  const own = s.state === 'work' ? hoursText(s.hours!) : s.state === 'none' ? '' : kindName(s.state === 'off' ? 'o' : s.state);
  const text = [tail ? t('до {time}@@shift', { time: endText(tail.end) }) : '', own].filter(Boolean).join(' · ');
  return text ? { k: markOf(s) ?? tail?.code ?? 'o', text, busy: s.state !== 'off' || !!tail } : null;
}

/** Есть ли что показать в этот день, кроме обычного выходного (для вида «Список») */
export const hasShift = (books: ShiftBook[], date: string) => books.some((b) => pill(b, date)?.busy);

/** Пилюли смен под датой: касание — изменить этот день */
export function ShiftPills({ books, date }: { books: ShiftBook[]; date: string }) {
  const list = books.map((b) => ({ b, p: pill(b, date) })).filter((x) => x.p);
  if (!list.length) return null;
  return (
    <div className="shf-pills">
      {list.map(({ b, p }) => (
        <button key={b.id} type="button" className="shf-pill" style={planColor(b.color)} onClick={() => openShiftDay(b.id, date)}>
          {p!.k === 'o' ? <i className="shf-dot" aria-hidden="true" /> : <ShiftMark kind={p!.k} />}
          <span className="shf-pill-text">{books.length > 1 ? `${b.name}: ${p!.text}` : p!.text}</span>
          <span className="sr-only">{t('Изменить день')}</span>
        </button>
      ))}
    </div>
  );
}

/** Строка «весь день» в сетке часов: буква и часы; в неделе на телефоне остаётся буква. Выходной — только в виде «День» */
export function ShiftChips({ books, date, offToo }: { books: ShiftBook[]; date: string; offToo: boolean }) {
  return books.map((b) => {
    const s = shiftOn(b, date);
    const k = markOf(s);
    if (!k && !(offToo && s.state === 'off')) return null;
    const text = s.state === 'work' ? hoursText(s.hours!) : kindName(k ?? 'o');
    return (
      <button
        key={b.id}
        type="button"
        className="shf-chip"
        style={planColor(b.color)}
        title={`${b.name} · ${text}`}
        aria-label={`${b.name}: ${k ? `${kindName(k)} ` : ''}${s.state === 'work' ? text : k ? '' : text}`.trim()}
        onClick={(e) => {
          e.stopPropagation();
          openShiftDay(b.id, date);
        }}
      >
        {k && <ShiftMark kind={k} />}
        <span>{text}</span>
      </button>
    );
  });
}

/** Полоса смены по часам — под задачами дня; нажатия проходят сквозь неё. Графики — рядом, каждый своей колонкой */
export function ShiftBands({ books, date, hour }: { books: ShiftBook[]; date: string; hour: number }) {
  return books.map((b, i) =>
    piecesOn(b, date).map((p) => (
      <div
        key={`${b.id}:${p.date}`}
        className="shf-band"
        data-k={p.code}
        aria-hidden="true"
        style={{ ...planColor(b.color), top: (p.start / 60) * hour, height: ((p.end - p.start) / 60) * hour, left: `${(i / books.length) * 100}%`, width: `${100 / books.length}%` }}
      />
    )),
  );
}

/** «Сегодня»: «Смена 08:00–20:00 · завтра выходной». Касание — весь график */
export function ShiftLines({ books, date, nowMin }: { books: ShiftBook[]; date: string; nowMin: number | null }) {
  return books.map((b) => {
    const l = dayLine(b, date, nowMin);
    if (!l) return null;
    const tail = nowMin == null ? undefined : piecesOn(b, date).find((p) => p.tail && p.end > nowMin);
    const k = tail?.code ?? markOf(shiftOn(b, date));
    return (
      <button key={b.id} type="button" className="shf-line" style={planColor(b.color)} onClick={() => openShifts(b.id, date)}>
        {k ? <ShiftMark kind={k} /> : <i className="shf-dot" aria-hidden="true" />}
        <span className="shf-line-text">
          {books.length > 1 && <small>{b.name}: </small>}
          <b>{l.main}</b>
          {l.next && <span> · {l.next}</span>}
        </span>
        <CaretRight size={14} weight="bold" aria-hidden="true" />
      </button>
    );
  });
}
