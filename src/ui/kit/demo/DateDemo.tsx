/**
 * Песочница даты (только DEV, /?qa&kitdemo#date, раздел KitDemo): месяц, ряд вариантов, страница инструмента, поле формы.
 * Значения выводятся под каждой деталью (data-kd) — по ним стенд проверяет касания.
 */
import { useMemo, useState } from 'react';
import { draftOf, whenCtx, whenSummary, type WhenDraft } from '../../../tasks/when';
import { DatePage } from '../../../tasks/ui/when/DatePage';
import { DateField } from '../date/DateField';
import { DateGrid } from '../date/DateGrid';
import { DatePresets } from '../date/DatePresets';
import { addDays, type Ymd } from '../date/grid';

/** Загрузка для образца: все виды рисок рядом с сегодняшним днём */
const DEMO_LOAD = [0, 1, 2, 3, 4, 5, 6, 0, 2, 0, 1, 7, 0, 3];

export default function DateDemo() {
  const ctx = useMemo(() => whenCtx(), []);
  const today = ctx.today;
  const load = useMemo(() => {
    const m = new Map<Ymd, number>();
    for (let k = -10; k < 70; k++) m.set(addDays(today, k), DEMO_LOAD[(k + 140) % DEMO_LOAD.length]);
    return (d: Ymd) => m.get(d) ?? 0;
  }, [today]);
  const [grid, setGrid] = useState<Ymd | undefined>(addDays(today, 2));
  const [preset, setPreset] = useState<Ymd | undefined>();
  const [draft, setDraft] = useState<WhenDraft>(() => draftOf({ date: addDays(today, 2), time: '18:00', reminders: [0] }));
  const [paid, setPaid] = useState<Ymd | undefined>(today);
  const [due, setDue] = useState<Ymd | undefined>();
  const [month, setMonth] = useState('');

  return (
    <div className="kt-dd-demo">
      <section>
        <h2>DateGrid</h2>
        <DateGrid value={grid} onChange={setGrid} today={today} load={load} onMonth={setMonth} label="Дата" />
        <output data-kd="grid">{`${grid ?? '—'} · ${month || '—'}`}</output>
      </section>
      <section>
        <h2>DatePresets</h2>
        <DatePresets value={preset} today={today} onChange={setPreset} />
        <output data-kd="presets">{preset ?? '—'}</output>
      </section>
      <section>
        <h2>DatePage</h2>
        <div className="kt-dd-field">
          <DatePage draft={draft} ctx={ctx} onChange={setDraft} presets />
        </div>
        <output data-kd="page">{whenSummary(draft, today)}</output>
      </section>
      <section>
        <h2>DateField</h2>
        <DateField label="Дата" value={paid} onChange={setPaid} max={addDays(today, 60)} />
        <div style={{ height: 8 }} />
        <DateField label="Срок" value={due} onChange={setDue} optional min={today} />
        <output data-kd="field">{`${paid ?? '—'} · ${due ?? '—'}`}</output>
      </section>
      <style>{CSS}</style>
    </div>
  );
}

const CSS = `
.kt-dd-demo{display:flex;flex-direction:column;gap:28px;box-sizing:border-box;width:100%;min-width:0;max-width:480px;margin:0 auto;padding:16px 16px 48px;background:var(--panel);color:var(--ink);font-family:var(--kt-font)}
.kt-dd-demo h2{margin:0 0 8px;font-size:13px;font-weight:600;color:var(--ink-2);letter-spacing:.02em}
.kt-dd-demo output{display:block;margin-top:6px;font-size:13px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.kt-dd-demo .kt-dd-field{margin:0 -16px;padding:8px 0 0;border-radius:22px;background:var(--panel);box-shadow:0 0 0 1px var(--well-2)}
`;
