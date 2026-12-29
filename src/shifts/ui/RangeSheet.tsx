/** Отпуск или больничный промежутком: с какого по какое. Смены этих дней уходят, схема не сдвигается */
import { useState } from 'react';
import { nw, t } from '../../i18n/index';
import { daysBetween } from '../../tasks/model';
import { DateField } from '../../ui/kit/date/DateField';
import { Segmented } from '../../ui/kit/Segmented';
import { Sheet } from '../../ui/sheet/Sheet';
import { addDaysYmd, todayYmd } from '../../utils/mapTasks';
import { uid } from '../../utils/tree';
import type { RangeKind, ShiftBook, ShiftDay } from '../model';
import { baseDay, rangePatch } from '../model';
import { applyDays } from '../store';
import { kindName } from '../text';
import { planColor } from './parts';

export function RangeSheet({ book, edit, date, onClose }: { book: ShiftBook; edit?: ShiftDay; date?: string; onClose: () => void }) {
  const [kind, setKind] = useState<RangeKind>((edit?.kind as RangeKind) ?? 'vac');
  const [from, setFrom] = useState(edit?.date ?? date ?? todayYmd());
  const [to, setTo] = useState(edit?.to ?? addDaysYmd(from, 13));
  const days = daysBetween(from, to) + 1;
  let lost = 0;
  for (let i = 0; i < Math.min(days, 366); i++) if (baseDay(book, addDaysYmd(from, i)).state === 'work') lost++;
  const save = () => {
    applyDays(rangePatch(book, kind, from, to, uid, edit?.id), kind === 'vac' ? t('Отпуск отмечен') : t('Больничный отмечен'));
    onClose();
  };
  return (
    <Sheet
      title={edit ? kindName(edit.kind) : t('Отпуск или больничный')}
      width={420}
      className="shf-sheet"
      onClose={onClose}
      secondary={
        edit && {
          label: t('Удалить'),
          danger: true,
          onClick: () => {
            applyDays({ put: [], drop: [edit.id] }, edit.kind === 'vac' ? t('Отпуск убран') : t('Больничный убран'));
            onClose();
          },
        }
      }
      primary={{ label: t('Готово'), onClick: save, disabled: days < 1 }}
    >
      <div className="shf-fields" style={planColor(book.color)}>
        <Segmented
          label={t('Что отметить')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'vac', label: kindName('vac') },
            { value: 'sick', label: kindName('sick') },
          ]}
        />
        <DateField
          label={t('Первый день')}
          value={from}
          onChange={(v) => {
            if (!v) return;
            // сдвинули начало — длина та же
            setTo(addDaysYmd(v, Math.max(0, days - 1)));
            setFrom(v);
          }}
        />
        <DateField label={t('Последний день')} value={to} min={from} onChange={(v) => v && setTo(v)} />
      </div>
      <div className="hgf-hint">
        {t('{n}, из них смен по графику: {k}', { n: nw(Math.max(0, days), 'день', 'дня', 'дней'), k: lost })}
      </div>
    </Sheet>
  );
}
