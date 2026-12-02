/**
 * Ряд вариантов даты: Сегодня · Завтра · Выходные · + неделя и закреплённое справа «Без даты».
 * Выбранный вариант подсвечивается на месте; повторное касание его не снимает (дату снимает «Без даты»).
 *   <DatePresets value={date} today={today} onChange={setDate} />
 */
import { t } from '../../../i18n/index';
import { quickDates, type QuickDate } from '../../../tasks/when';
import { Chip, ChipRow } from '../Chip';
import { uniqueDates, type Ymd } from './grid';

const name = (q: QuickDate) =>
  q.id === 'today' ? t('Сегодня') : q.id === 'tomorrow' ? t('Завтра') : q.id === 'weekend' ? (q.next ? t('След. выходные') : t('Выходные')) : t('+ неделя');

export function DatePresets({ value, today, onChange, none = true }: { value?: Ymd; today: Ymd; onChange(v: Ymd | undefined): void; none?: boolean }) {
  return (
    <ChipRow
      label={t('Дата')}
      pinned={
        none && (
          <Chip selected={!value} onClick={() => value && onChange(undefined)}>
            {t('Без даты')}
          </Chip>
        )
      }
    >
      {uniqueDates(quickDates(today)).map((q) => (
        <Chip key={q.id} selected={value === q.date} onClick={() => value !== q.date && onChange(q.date)}>
          {name(q)}
        </Chip>
      ))}
    </ChipRow>
  );
}
