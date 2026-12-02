/**
 * Песочница времени (только DEV, /?qa&kitdemo#time, раздел KitDemo): страница «Время» в поле 318, отдельная лента,
 * поле формы, цифровой блок (время, число, сумма). Значения выводятся под деталями (data-kt) — по ним стенд проверяет касания.
 */
import { useMemo, useState } from 'react';
import { TimePage } from '../../../tasks/ui/when/TimePage';
import { draftOf, whenCtx, whenSummary, type WhenDraft } from '../../../tasks/when';
import { DayOverview } from '../time/DayOverview';
import { Keypad } from '../time/Keypad';
import { moneyKey, numberKey, timeKey, timeStart, type TimeState } from '../time/keypadCore';
import { TimeField } from '../time/TimeField';
import { TimeTape } from '../time/TimeTape';
import { hm, type Busy } from '../time/tape';

/** Занятость образца: дела разных списков, одно — после «сейчас», два — друг на друге */
const BUSY: Busy[] = [
  { start: 600, end: 645, title: 'Созвон с командой Qadam', color: '#8e5cf0' },
  { start: 930, end: 1020, title: 'Подготовить питч для инвесторов', color: '#f08a24' },
  { start: 1140, end: 1200, title: 'Тренировка в зале', color: '#2fae57' },
  { start: 1170, end: 1215, title: 'Ужин', color: '#e2478c' },
];

const PRESETS: Record<string, () => Partial<WhenDraft>> = {
  free: () => ({ time: '17:00', duration: 90, reminders: [-10] }),
  clash: () => ({ time: '18:30', duration: 90, reminders: [0] }),
  none: () => ({ reminders: [540] }),
  late: () => ({ time: '23:00', duration: 90, reminders: [] }),
};

export default function TimeDemo() {
  const ctx = useMemo(() => whenCtx(), []);
  const [draft, setDraft] = useState<WhenDraft>(() => draftOf({ date: ctx.today, ...PRESETS.free() }));
  const [span, setSpan] = useState({ start: 1020, dur: 90 });
  const [act, setAct] = useState<'start' | 'end'>('start');
  const [field, setField] = useState<string | undefined>('07:30');
  const [field2, setField2] = useState<string | undefined>();
  const [pad, setPad] = useState<TimeState>(timeStart);
  const [num, setNum] = useState('');
  const [money, setMoney] = useState({ expr: '', value: 0 });

  const out = [whenSummary(draft, ctx.today), `rem=${draft.reminders.join(',')}`, `alarm=${!!draft.alarm}`, `rep=${JSON.stringify(draft.repeat ?? null)}`].join(' | ');
  return (
    <div className="kt-tdemo">
      <section>
        <h2>TimePage · поле 318</h2>
        <div className="kt-tdemo-row">
          {Object.keys(PRESETS).map((k) => (
            <button key={k} type="button" data-preset={k} onClick={() => setDraft(draftOf({ date: ctx.today, ...PRESETS[k]() }))}>
              {k}
            </button>
          ))}
        </div>
        <div className="kt-tdemo-field" data-kt-field="">
          <TimePage draft={draft} ctx={ctx} onChange={setDraft} busy={BUSY} />
        </div>
        <output data-kt="page">{out}</output>
      </section>
      <section>
        <h2>TimeTape + DayOverview</h2>
        <DayOverview start={span.start} dur={span.dur} busy={BUSY} now={ctx.now} onPickStart={(m) => setSpan({ ...span, start: m })} />
        <div className="kt-tdemo-bleed">
          <TimeTape start={span.start} dur={span.dur} active={act} busy={BUSY} now={ctx.now} label="Лента" onChange={setSpan} onActive={setAct} />
        </div>
        <output data-kt="tape">{`${span.start},${span.dur},${act} · ${hm(span.start)}–${hm(span.start + span.dur)}`}</output>
      </section>
      <section>
        <h2>TimeField</h2>
        <TimeField label="Напомнить в" value={field} onChange={setField} />
        <div style={{ height: 8 }} />
        <TimeField label="Начало фокуса" value={field2} onChange={setField2} optional />
        <output data-kt="field">{`${field ?? '—'} · ${field2 ?? '—'}`}</output>
      </section>
      <section>
        <h2>Keypad</h2>
        <div className="kt-tdemo-big">{pad.text || '––:––'}</div>
        <div className="kt-tdemo-kp">
          <Keypad layout="time" onKey={(k) => setPad((s) => (timeKey(s, k).bad ? s : timeKey(s, k)))} />
        </div>
        <output data-kt="kp-time">{`${pad.digits}|${pad.minutes ?? ''}|${pad.done}`}</output>
        <div className="kt-tdemo-big">{num || '0'}</div>
        <div className="kt-tdemo-kp">
          <Keypad layout="number" onKey={(k) => setNum((s) => numberKey(s, k, 999))} />
        </div>
        <output data-kt="kp-num">{num}</output>
        <div className="kt-tdemo-big">
          {money.expr || '0'} <small>= {money.value}</small>
        </div>
        <div className="kt-tdemo-kp">
          <Keypad layout="money" onKey={(k) => setMoney((s) => moneyKey(s.expr, k))} />
        </div>
        <output data-kt="kp-money">{`${money.expr}|${money.value}`}</output>
      </section>
      <style>{CSS}</style>
    </div>
  );
}

const CSS = `
.kt-tdemo{display:flex;flex-direction:column;gap:28px;box-sizing:border-box;width:100%;min-width:0;max-width:480px;margin:0 auto;padding:16px 16px 48px;background:var(--panel);color:var(--ink);font-family:var(--kt-font)}
.kt-tdemo h2{margin:0 0 8px;font-size:13px;font-weight:600;color:var(--ink-2);letter-spacing:.02em}
.kt-tdemo output{display:block;margin-top:6px;font-size:12px;line-height:16px;color:var(--ink-2);font-variant-numeric:tabular-nums;word-break:break-all}
.kt-tdemo-row{display:flex;gap:6px;margin-bottom:8px}
.kt-tdemo-row button{height:30px;padding:0 10px;border:0;border-radius:8px;background:var(--well);color:var(--ink);font:inherit;font-size:13px}
.kt-tdemo-field{position:relative;height:318px;width:min(100vw,440px);margin-left:calc(50% - min(50vw,220px));border-radius:22px;background:var(--panel);box-shadow:0 0 0 1px var(--well-2);overflow:hidden}
.kt-tdemo-bleed{width:min(100vw,440px);margin-left:calc(50% - min(50vw,220px))}
.kt-tdemo-big{font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;margin:12px 0 6px}
.kt-tdemo-big small{font-size:17px;color:var(--ink-2);font-weight:560}
.kt-tdemo-kp{height:250px}
`;
