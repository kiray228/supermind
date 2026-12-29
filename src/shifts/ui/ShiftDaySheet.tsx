/** Один день графика: подмена, лишняя смена, выходной, отпуск. Схема дальше не сдвигается */
import { useState } from 'react';
import { nw, t } from '../../i18n/index';
import { dayLabel, daysBetween, longDate, shortDate } from '../../tasks/model';
import { DateField } from '../../ui/kit/date/DateField';
import { Tiles, type TileItem } from '../../ui/kit/Tiles';
import { TimeField } from '../../ui/kit/time/TimeField';
import { Sheet } from '../../ui/sheet/Sheet';
import { uid } from '../../utils/tree';
import type { DayKind, RangeKind, ShiftBook, ShiftHours } from '../model';
import { baseDay, codesIn, hoursFor, isWork, rangeOn, rangePatch, setDayPatch, shiftOn, spanOf, swapPatch } from '../model';
import { applyDays } from '../store';
import { dayStateText, kindName, shiftText } from '../text';
import { planColor, ShiftMark } from './parts';

export function ShiftDaySheet({ book, date, onClose, onAll }: { book: ShiftBook; date: string; onClose: () => void; /** открыть весь график; нет — он уже открыт под этим окном */ onAll?: () => void }) {
  const base = baseDay(book, date);
  const cur = shiftOn(book, date);
  const range = rangeOn(book, date);
  const first: DayKind = !cur.changed ? 'plan' : cur.state === 'work' ? cur.code! : cur.state === 'off' ? 'o' : (cur.state as RangeKind);
  const [kind, setKind] = useState<DayKind>(first);
  const [hours, setHours] = useState<ShiftHours | undefined>(cur.changed ? cur.hours : undefined);
  const inRange = range && range.kind === first ? range : undefined;
  const [from, setFrom] = useState(inRange?.date ?? date);
  const [to, setTo] = useState(inRange?.to ?? date);
  const [swap, setSwap] = useState<string>();
  const h = isWork(kind) ? (hours ?? hoursFor(book, kind)) : undefined;
  /** часы этого дня поправили, вид смены прежний */
  const retimed = !!h && !!hours && (hours.from !== cur.hours?.from || hours.to !== cur.hours?.to);

  const pick = (k: DayKind) => {
    setKind(k);
    if (k !== kind) setHours(undefined);
  };
  const save = () => {
    const day = dayLabel(date);
    if (kind === 'vac' || kind === 'sick') {
      if (kind !== first || from !== (inRange?.date ?? date) || to !== (inRange?.to ?? date))
        applyDays(rangePatch(book, kind, from, to, uid, inRange?.id), kind === 'vac' ? t('Отпуск отмечен') : t('Больничный отмечен'));
    } else if (kind === 'o' && swap && swap !== date) applyDays(swapPatch(book, date, swap), t('Смена перенесена на {day}', { day: shortDate(swap) }));
    else if (kind !== first || retimed) {
      const text = h && isWork(kind) ? shiftText({ date, state: 'work', code: kind, hours: h, ...spanOf(h), changed: true }) : kindName(kind);
      applyDays(setDayPatch(book, date, kind, h), kind === 'plan' ? t('{day}: снова по графику', { day }) : `${day}: ${text}`);
    }
    onClose();
  };

  // вечерняя смена — только тем, у кого она бывает
  const items: TileItem<DayKind>[] = [
    { id: 'plan', label: t('По графику'), color: 'transparent', count: base.state === 'work' ? kindName(base.code!) : base.state === 'off' ? kindName('o') : '—' },
    { id: 'o', label: kindName('o'), color: 'transparent' },
    { id: 'd', label: kindName('d'), icon: <ShiftMark kind="d" /> },
    ...(codesIn(book.cycle).includes('e') || kind === 'e' ? [{ id: 'e' as const, label: kindName('e'), icon: <ShiftMark kind="e" /> }] : []),
    { id: 'n', label: kindName('n'), icon: <ShiftMark kind="n" /> },
    { id: 'f', label: kindName('f'), icon: <ShiftMark kind="f" /> },
    { id: 'vac', label: kindName('vac'), icon: <ShiftMark kind="vac" /> },
    { id: 'sick', label: kindName('sick'), icon: <ShiftMark kind="sick" /> },
  ];

  return (
    <Sheet title={longDate(date)} width={440} className="shf-sheet" onClose={onClose} secondary={onAll && { label: t('Весь график'), onClick: onAll }} primary={{ label: t('Готово'), onClick: save, disabled: (kind === 'vac' || kind === 'sick') && to < from }}>
      <div className="shf-daysheet" style={planColor(book.color)}>
        <p className="shf-day-now">
          <i className="shf-dot" aria-hidden="true" />
          {[book.name, dayStateText(cur) || t('графика в этот день нет')].join(' · ')}
        </p>
        <Tiles label={t('Что в этот день')} items={items} value={kind} onChange={pick} />
        {h && isWork(kind) && (
          <div className="hgf-cells shf-hours shf-gap">
            <TimeField label={t('Начало')} value={h.from} onChange={(v) => v && setHours({ ...h, from: v })} />
            <TimeField label={t('Конец')} value={h.to} onChange={(v) => v && setHours({ ...h, to: v })} />
          </div>
        )}
        {kind === 'o' && (base.state === 'work' || cur.state === 'work') && first !== 'o' && (
          <div className="shf-gap">
            <DateField label={t('Отработаю в другой день')} value={swap} optional placeholder={t('Нет')} onChange={setSwap} />
          </div>
        )}
        {(kind === 'vac' || kind === 'sick') && (
          <>
            <div className="shf-fields shf-gap">
              <DateField label={t('Первый день')} value={from} onChange={(v) => v && (setFrom(v), v > to && setTo(v))} />
              <DateField label={t('Последний день')} value={to} min={from} onChange={(v) => v && setTo(v)} />
            </div>
            {to >= from && <div className="hgf-hint">{nw(daysBetween(from, to) + 1, 'день', 'дня', 'дней')}</div>}
          </>
        )}
        <div className="hgf-hint">{t('Меняется только этот выбор, остальной график не сдвигается.')}</div>
      </div>
    </Sheet>
  );
}
