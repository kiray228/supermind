/** Окна графика смен поверх любого раздела: график, настройка, один день */
import { useEffect } from 'react';
import { useTasks } from '../../tasks/store';
import { shiftBooks } from '../model';
import { ShiftDaySheet } from './ShiftDaySheet';
import { ShiftEditor } from './ShiftEditor';
import { ShiftsSheet } from './ShiftsSheet';
import { closeShifts, openShifts, useShiftUi } from './state';

export default function ShiftsHost() {
  const { plan, edit, day } = useShiftUi();
  const data = useTasks((s) => s.data);
  const books = shiftBooks(data);
  const dayBook = day && books.find((b) => b.id === day.plan);
  // графика ещё нет — «График смен» открывает сразу форму нового
  const fresh = !!plan && !books.length && !edit;
  // день удалённого графика (напоминание со вчерашнего дня): показывать нечего
  const lost = !!data && !!day && !dayBook;
  useEffect(() => {
    if (lost) closeShifts('day');
  }, [lost]);

  if (!data) return null;
  const target = edit?.id ? data.shifts?.find((p) => p.id === edit.id) : undefined;
  return (
    <>
      {plan && books.length > 0 && <ShiftsSheet books={books} id={plan.id} date={plan.date} onSelect={(id) => openShifts(id)} onClose={() => closeShifts('plan')} />}
      {dayBook && (
        <ShiftDaySheet
          key={`${day.plan}:${day.date}`}
          book={dayBook}
          date={day.date}
          onClose={() => closeShifts('day')}
          onAll={plan ? undefined : () => (closeShifts('day'), openShifts(day.plan, day.date))}
        />
      )}
      {(edit || fresh) && (
        <ShiftEditor
          key={edit?.id ?? 'new'}
          plan={target}
          onClose={() => {
            closeShifts('edit');
            if (fresh) closeShifts('plan');
          }}
          onSaved={(id) => !target && openShifts(id)}
        />
      )}
    </>
  );
}
