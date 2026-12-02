/**
 * Страница «Дата» инструмента (быстрый ввод, окно задачи): строка «пт 27 — 4 дела» и месяц.
 * Черновик меняется только через when.ts: день — setDate, повторное касание дня — clearDate (вместе с датой уходят
 * время, повтор и напоминания; restoreDate вернёт их). Загрузка дней — из задач (dayLoad), если не передали свою.
 * presets — ряд «Сегодня · Завтра · … · Без даты» над месяцем (там, где нет своей строки шага);
 * line={false} — без строки «пт 27 — 4 дела» (её уже показывает строка шага: dateLine из ui/kit/date/label).
 * Высота: строка 18 + месяц 318 = 336 — помещается в поле высотой с клавиатуру.
 */
import { useEffect, useMemo, useState } from 'react';
import { t } from '../../../i18n/index';
import { ensureTasks, useTasks } from '../../store';
import { clearDate, dayLoad, setDate, type WhenCtx, type WhenDraft } from '../../when';
import { DateGrid } from '../../../ui/kit/date/DateGrid';
import { DatePresets } from '../../../ui/kit/date/DatePresets';
import { addDays, addMonths, monthStart, type Ymd } from '../../../ui/kit/date/grid';
import { dateLine } from '../../../ui/kit/date/label';

/** Перегруз дня: с этого числа дел строка — цветом предупреждения */
const MANY = 6;

export function DatePage({
  draft,
  ctx,
  onChange,
  load,
  presets,
  line = true,
}: {
  draft: WhenDraft;
  ctx: WhenCtx;
  onChange(d: WhenDraft): void;
  load?: (d: Ymd) => number;
  presets?: boolean;
  line?: boolean;
}) {
  const [month, setMonth] = useState(() => monthStart(draft.date ?? ctx.today));
  const data = useTasks((s) => s.data);
  // задачи ещё не читались (окно открыли раньше списка) — прочитать: загрузка дней появится сама
  useEffect(() => {
    if (!load && !data) void ensureTasks();
  }, [load, data]);
  // свои дела по дням: показанный месяц и по два соседних с каждой стороны (их видно при листании)
  const own = useMemo(() => {
    if (load || !data) return null;
    return dayLoad(data.tasks, addDays(addMonths(month, -2), -7), addDays(addMonths(month, 3), 7), { today: ctx.today });
  }, [load, data, month, ctx.today]);
  const count = useMemo(() => load ?? ((d: Ymd) => own?.get(d) ?? 0), [load, own]);

  const pick = (v: Ymd | undefined) => onChange(v ? setDate(draft, v, ctx) : clearDate(draft));
  const n = draft.date ? count(draft.date) : 0;
  return (
    <div className="kt-dpg">
      {presets && <DatePresets value={draft.date} today={ctx.today} onChange={pick} />}
      {line && (
        <p className={`kt-dpg-line${n >= MANY ? ' many' : ''}`} aria-live="polite">
          {draft.date ? dateLine(draft.date, n) : t('Без даты')}
        </p>
      )}
      <DateGrid value={draft.date} onChange={pick} today={ctx.today} load={count} onMonth={setMonth} label={t('Дата')} />
    </div>
  );
}
