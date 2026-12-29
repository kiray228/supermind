/** График смен: месяц с касанием дня, итоги, отпуска, выгрузка. Графиков несколько — чипы сверху */
import { useState } from 'react';
import { fmtMoney } from '../../finance/model';
import { FormLabel, SwitchLine } from '../../habits/sheetParts';
import { monthYear } from '../../i18n/dates';
import { t, tn } from '../../i18n/index';
import { daysBetween, durationLabel, mondayOf, MONTHS } from '../../tasks/model';
import { exportShiftsIcs } from '../../tasks/sync';
import { CaretLeft, CaretRight } from '../../ui/dirIcons';
import { Button } from '../../ui/kit/Button';
import { Chip, ChipRow } from '../../ui/kit/Chip';
import { RowValue } from '../../ui/kit/Field';
import { Sheet } from '../../ui/sheet/Sheet';
import { fromYmd, todayYmd } from '../../utils/mapTasks';
import type { ShiftBook, ShiftDay } from '../model';
import { shiftTotals } from '../model';
import { patchPlan } from '../store';
import { dayLine, kindName, rangeText } from '../text';
import { planColor, ShiftGrid } from './parts';
import { RangeSheet } from './RangeSheet';
import { openShiftDay, openShiftEditor } from './state';

const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (ymd: string) => ymd.slice(0, 7);
function shiftMonth(m: string, n: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function ShiftsSheet({ books, id, date, onSelect, onClose }: { books: ShiftBook[]; id?: string; date?: string; onSelect: (id: string) => void; onClose: () => void }) {
  const today = todayYmd();
  const [month, setMonth] = useState(() => monthOf(date ?? today));
  const [range, setRange] = useState<{ edit?: ShiftDay } | null>(null);
  const book = books.find((b) => b.id === id) ?? books[0];

  const first = `${month}-01`;
  const last = `${month}-${pad(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate())}`;
  const from = mondayOf(first);
  const weeks = Math.ceil((daysBetween(from, last) + 1) / 7);
  const sum = shiftTotals(book, first, last);
  const now = new Date();
  const line = dayLine(book, today, now.getHours() * 60 + now.getMinutes());
  const m0 = fromYmd(first);
  // отпуска и больничные: то, что ещё не закончилось, и то, что попало в показанный месяц
  const ranges = book.ranges.filter((r) => r.to! >= today || (r.to! >= first && r.date <= last));

  return (
    <>
      <Sheet title={t('График смен')} size="tall" width={520} className="shf-sheet" onClose={onClose} secondary={{ label: t('Ещё график'), onClick: () => openShiftEditor() }} primary={{ label: t('Настроить'), onClick: () => openShiftEditor(book.id) }}>
        <div style={planColor(book.color)}>
          {books.length > 1 && (
            <div className="shf-plans">
              <ChipRow label={t('График смен')}>
                {books.map((b) => (
                  <Chip key={b.id} selected={b.id === book.id} icon={<i className="shf-dot" style={planColor(b.color)} aria-hidden="true" />} onClick={() => onSelect(b.id)}>
                    {b.name}
                  </Chip>
                ))}
              </ChipRow>
            </div>
          )}
          <div className="shf-now">
            {books.length === 1 && <span className="shf-now-name">{book.name}</span>}
            {line ? (
              <p>
                <b>{line.main}</b>
                {line.next && <span> · {line.next}</span>}
              </p>
            ) : (
              <p>{t('Смен больше нет: график закончился или ещё не начался')}</p>
            )}
          </div>

          <div className="shf-month">
            <Button kind="quiet" size="m" icon={<CaretLeft size={20} weight="bold" />} label={t('Предыдущий месяц')} onClick={() => setMonth(shiftMonth(month, -1))} />
            <h3>
              {month === monthOf(today) ? (
                monthYear(m0, MONTHS[m0.getMonth()])
              ) : (
                <button type="button" onClick={() => setMonth(monthOf(today))} title={t('Сегодня')}>
                  {monthYear(m0, MONTHS[m0.getMonth()])}
                </button>
              )}
            </h3>
            <Button kind="quiet" size="m" icon={<CaretRight size={20} weight="bold" />} label={t('Следующий месяц')} onClick={() => setMonth(shiftMonth(month, 1))} />
          </div>
          <ShiftGrid book={book} from={from} weeks={weeks} month={month} label={t('Дни месяца')} onPick={(d) => openShiftDay(book.id, d)} />
          <div className="hgf-hint">{t('Коснитесь дня, чтобы отметить подмену, отпуск или больничный.')}</div>

          <div className="shf-sum">
            <Cell value={sum.shifts} label={tn(sum.shifts, 'смена', 'смены', 'смен')} />
            <Cell value={durationLabel(Math.round(sum.minutes))} label={t('за месяц')} />
            {sum.nights > 0 && <Cell value={sum.nights} label={tn(sum.nights, 'ночная', 'ночные', 'ночных')} />}
            {sum.vac > 0 && <Cell value={sum.vac} label={tn(sum.vac, 'день отпуска', 'дня отпуска', 'дней отпуска')} />}
            {sum.sick > 0 && <Cell value={sum.sick} label={tn(sum.sick, 'день больничного', 'дня больничного', 'дней больничного')} />}
            {sum.pay !== undefined && <Cell wide value={fmtMoney(sum.pay, book.rate!.cur)} label={t('примерно за месяц')} />}
          </div>

          <FormLabel>{t('Отпуск и больничный')}</FormLabel>
          <div className="shf-rows">
            {ranges.map((r) => (
              <RowValue key={r.id} label={kindName(r.kind)} value={rangeText(r.date, r.to)} onClick={() => setRange({ edit: r })} />
            ))}
            <RowValue label={t('Отметить отпуск или больничный')} onClick={() => setRange({})} />
          </div>

          <FormLabel>{t('Календарь')}</FormLabel>
          <SwitchLine label={t('Показывать этот график')} sub={t('Выключен — смен не видно в календаре и на «Сегодня», напоминаний нет')} checked={!book.off} onChange={(on) => patchPlan(book.id, { off: on ? undefined : true })} />
          <div className="shf-rows">
            <RowValue label={t('Смены в календарь (.ics)')} value={t('на год')} onClick={() => void exportShiftsIcs([book])} />
          </div>
        </div>
      </Sheet>
      {range && <RangeSheet book={book} edit={range.edit} onClose={() => setRange(null)} />}
    </>
  );
}

function Cell({ value, label, wide }: { value: string | number; label: string; wide?: boolean }) {
  return (
    <div className={wide ? 'is-wide' : undefined}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}
