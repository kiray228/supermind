/** «Месяц начинается»: число, с которого считаются бюджет, обзор и аналитика (день зарплаты) */
import { useState } from 'react';
import { t } from '../../i18n/index';
import { hapticSelection } from '../../ui/haptics';
import { monthDayOf, monthLabel, type FinanceData } from '../model';
import { setFinancePrefs } from '../store';
import { Sheet, useToday } from './common';

/** «С 1-го числа» — для строк меню */
export const monthDayText = (day: number): string => (day === 31 ? t('С последнего дня') : t('С {n}-го числа', { n: day }));

export function MonthDaySheet({ data, onClose }: { data: FinanceData; onClose: () => void }) {
  const today = useToday();
  const was = monthDayOf(data);
  const [day, setDay] = useState(was);
  const save = () => {
    if (day !== was) setFinancePrefs({ monthDay: day });
    onClose();
  };
  return (
    <Sheet title={t('Месяц начинается')} onClose={onClose} width={420} held={day !== was} onSave={save} primary={{ label: t('Сохранить'), onClick: save }}>
      <div className="fn-form-stack">
        <div className="fn-md" role="radiogroup" aria-label={t('Месяц начинается')}>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={n === day}
              className={n === day ? 'is-on' : ''}
              onClick={() => {
                hapticSelection();
                setDay(n);
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="small muted fn-m0">
          {day === 1 ? t('Обычный календарный месяц.') : t('Сейчас это {range}. Так считаются бюджет, обзор и аналитика; записи не меняются.', { range: monthLabel(today, day) })}{' '}
          {day > 28 && t('В коротком месяце — с последнего дня.')}
        </p>
      </div>
    </Sheet>
  );
}
