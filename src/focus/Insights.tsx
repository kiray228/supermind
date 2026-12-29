/**
 * Фокус: метки сессии, «Куда ушло время», оценка дня, расписание и дыхание на перерыве.
 * Расчёты — в focus/focusStats.ts, здесь только окна и вёрстка.
 */
import { useMemo, useState } from 'react';
import { CalendarCheck, Plus, Tag, Trash, Wind } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import { durationLabel, longDate, MONTHS, type FocusSlot, type TasksData } from '../tasks/model';
import { setPrefs } from '../tasks/store';
import { setLabel, useFocus } from '../tasks/focusTimer';
import { notifyPermission, requestNotifyPermission } from '../tasks/sync';
import { Sheet } from '../ui/sheet/Sheet';
import { Segmented } from '../ui/kit/Segmented';
import { Stepper } from '../ui/kit/Stepper';
import { TimeField } from '../ui/kit/time/TimeField';
import { SwitchLine } from '../habits/sheetParts';
import { fromYmd } from '../utils/mapTasks';
import { uid } from '../utils/tree';
import { toast } from '../store/appStore';
import { nw, t, tn } from '../i18n/index';
import { monthYear } from '../i18n/dates';
import {
  cleanLabel,
  daysLabel,
  LABEL_MAX,
  LABEL_PRESETS,
  MAX_SLOTS,
  periodDays,
  recentLabels,
  meanScore,
  scoreHistory,
  scoreMonths,
  scoreOfDay,
  SCORE_BASE,
  SCORE_BONUS_EACH,
  SCORE_BONUS_MAX,
  SCORE_BROKEN_EACH,
  SCORE_DEFAULT_GOAL,
  SCORE_MIN_SESSION,
  SLOT_DEFAULT,
  timeReport,
  type ReportPeriod,
} from './focusStats';
import './insights.css';

// Пн … Вс: порядок недели в окне расписания (значения — как у Date.getDay)
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WD = [t('Вс'), t('Пн'), t('Вт'), t('Ср'), t('Чт'), t('Пт'), t('Сб')];

// ================= Метка сессии =================

/** Метка сессии без задачи: готовые, свои последние и «Своя…» */
export function LabelRow({ data }: { data: TasksData }) {
  const label = useFocus((s) => s.label);
  const [own, setOwn] = useState(false);
  const [text, setText] = useState('');
  const recent = useMemo(() => recentLabels(data.focus), [data.focus]);
  // метка, которой нет ни среди готовых, ни среди последних (выбрана и ещё не записана), тоже видна
  const all = [...LABEL_PRESETS, ...recent, ...(label && ![...LABEL_PRESETS, ...recent].includes(label) ? [label] : [])];
  const add = () => {
    const l = cleanLabel(text);
    if (l) setLabel(l);
    setText('');
    setOwn(false);
  };
  return (
    <div className="fi-label">
      <div className="fi-label-head">
        <Tag size={16} weight="bold" aria-hidden="true" />
        <span>{t('Метка')}</span>
        <span className="tiny faint">{t('для отчёта «Куда ушло время»')}</span>
      </div>
      <div className="fi-chips" role="group" aria-label={t('Метка')}>
        {all.map((l) => (
          <button key={l} type="button" className={'chip' + (label === l ? ' active' : '')} aria-pressed={label === l} onClick={() => setLabel(label === l ? undefined : l)}>
            {l}
          </button>
        ))}
        {own ? (
          <form
            className="fi-own"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input className="input" autoFocus value={text} maxLength={LABEL_MAX} placeholder={t('Своя метка')} aria-label={t('Своя метка')} enterKeyHint="done" onChange={(e) => setText(e.target.value)} onBlur={add} />
          </form>
        ) : (
          <button type="button" className="chip" onClick={() => setOwn(true)}>
            <Plus size={13} weight="bold" /> {t('Своя')}
          </button>
        )}
      </div>
    </div>
  );
}

// ================= Куда ушло время =================

const OTHER = 'rgba(120,120,128,.55)';
const PALETTE = ['#3b82f6', '#22c55e', '#f97316', '#a855f7', '#ec4899', '#14b8a6', '#f59e0b'];

export function TimeReportCard({ data, today }: { data: TasksData; today: string }) {
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const rep = useMemo(() => timeReport(data.focus, data.tasks, data.lists, today, period), [data.focus, data.tasks, data.lists, today, period]);
  return (
    <div className="card fx-panel fi-report">
      <div className="row fx-panel-head">
        <h3 className="grow">{t('Куда ушло время')}</h3>
        <div className="segmented" role="group" aria-label={t('Период')}>
          <button className={period === 'week' ? 'active' : ''} aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>
            {t('Неделя')}
          </button>
          <button className={period === 'month' ? 'active' : ''} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>
            {t('Месяц')}
          </button>
        </div>
      </div>
      {rep.total === 0 ? (
        <div className="faint small">{t('За {n} {days} фокуса не было. Поставьте метку или выберите задачу — и здесь появится разбивка.', { n: periodDays(period), days: tn(periodDays(period), 'день', 'дня', 'дней') })}</div>
      ) : (
        <>
          <div className="fi-total">
            <b>{durationLabel(rep.total)}</b>
            <span className="small muted">{t('всего за {n} {days}', { n: periodDays(period), days: tn(periodDays(period), 'день', 'дня', 'дней') })}</span>
          </div>
          <div className="fi-rows">
            {rep.slices.map((s, i) => (
              <div key={s.key} className="fi-row">
                <div className="fi-row-head">
                  <span className="fi-row-name ellipsis small">{s.name}</span>
                  <span className="fi-row-val small">
                    <b>{durationLabel(s.minutes)}</b> · {Math.round(s.share * 100)}%
                  </span>
                </div>
                <span className="fi-row-track">
                  <span className="fi-row-fill" style={{ width: `${Math.max(2, s.share * 100)}%`, background: s.none || s.key === 'rest' ? OTHER : (s.color ?? PALETTE[i % PALETTE.length]) }} />
                </span>
              </div>
            ))}
          </div>
          <div className="tiny faint">{t('Сессия с задачей считается за её список, без задачи — за метку.')}</div>
        </>
      )}
    </div>
  );
}

// ================= Оценка дня =================

export function ScoreCard({ data, today }: { data: TasksData; today: string }) {
  const goal = data.prefs.pomo.goal;
  const [span, setSpan] = useState<'14' | '30' | 'year'>('14');
  const hist = useMemo(() => scoreHistory(data.focus, today, goal, span === '30' ? 30 : 14), [data.focus, today, goal, span]);
  const months = useMemo(() => (span === 'year' ? scoreMonths(data.focus, today, goal) : []), [data.focus, today, goal, span]);
  const mean = useMemo(() => {
    if (span !== 'year') return meanScore(hist);
    const days = months.reduce((a, m) => a + m.days, 0);
    return days ? Math.round(months.reduce((a, m) => a + m.score * m.days, 0) / days) : null;
  }, [span, hist, months]);
  const monthName = (ym: string) => {
    const d = fromYmd(`${ym}-01`);
    return monthYear(d, MONTHS[d.getMonth()]);
  };
  const cols =
    span === 'year'
      ? months.map((m) => ({ key: m.month, score: m.score, now: today.startsWith(m.month), title: `${monthName(m.month)}: ${m.score}` }))
      : hist.map((h) => ({ key: h.day, score: h.score, now: h.day === today, title: `${longDate(h.day)}: ${h.score}` }));
  const day = scoreOfDay(data.focus, today, goal);
  const R = 26;
  const C = 2 * Math.PI * R;
  return (
    <div className="fi-score">
      <div className="fi-score-top">
        <div className="fi-ring" role="img" aria-label={t('Оценка фокуса за день: {n} из 100', { n: day.score })}>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle className="fi-ring-bg" cx="32" cy="32" r={R} />
            <circle className="fi-ring-fg" cx="32" cy="32" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - day.score / 100)} transform="rotate(-90 32 32)" />
          </svg>
          <b>{day.score}</b>
        </div>
        <div className="fi-score-text">
          <div className="fi-score-title">{t('Оценка дня')}</div>
          <div className="small muted">
            {day.minutes ? t('Фокус {time}, завершено сессий: {n}', { time: durationLabel(day.minutes), n: day.done }) : t('Пока без фокуса — оценка 0')}
            {day.broken > 0 && <> · {t('рассыпалось: {n}', { n: day.broken })}</>}
          </div>
        </div>
      </div>
      <Segmented
        label={t('Период')}
        value={span}
        onChange={setSpan}
        options={[
          { value: '14', label: nw(14, 'день', 'дня', 'дней') },
          { value: '30', label: nw(30, 'день', 'дня', 'дней') },
          { value: 'year', label: t('Год') },
        ]}
      />
      <div className={'fi-hist' + (span === '30' ? ' is-dense' : '')} role="img" aria-label={mean === null ? t('За этот период фокуса не было') : t('Средняя оценка за период: {n}', { n: mean })}>
        {cols.map((h) => (
          <span key={h.key} className={'fi-hist-col' + (h.now ? ' is-today' : '')} title={h.title}>
            <i style={{ height: `${Math.max(h.score ? 6 : 2, h.score)}%` }} />
          </span>
        ))}
      </div>
      <div className="small muted">
        {mean === null ? t('За этот период фокуса не было') : t('Средняя оценка за период: {n}', { n: mean })}
        {span === 'year' && mean !== null && <> · {t('столбец — месяц')}</>}
      </div>
      <div className="tiny faint fi-how">
        {t('Как считается: минуты к цели дня ({goal}) — до {base} баллов, +{plus} за каждую завершённую сессию от {min} мин (до +{cap}), −{minus} за рассыпавшуюся.', {
          goal: durationLabel(goal && goal > 0 ? goal : SCORE_DEFAULT_GOAL),
          base: SCORE_BASE,
          plus: SCORE_BONUS_EACH,
          min: SCORE_MIN_SESSION,
          cap: SCORE_BONUS_MAX,
          minus: SCORE_BROKEN_EACH,
        })}
      </div>
    </div>
  );
}

// ================= Расписание =================

const sameSlots = (a: FocusSlot[], b: FocusSlot[]) => JSON.stringify(a) === JSON.stringify(b);

function slotTitle(s: FocusSlot) {
  return `${daysLabel(s.days, WD, t('каждый день'), t('по будням'))} · ${s.time} · ${durationLabel(s.minutes)}`;
}

/** Строка-вход на экране «Фокус»: расписание и дыхание */
export function FocusExtras({ data, onBreath }: { data: TasksData; onBreath: () => void }) {
  const [open, setOpen] = useState(false);
  const slots = (data.prefs.focusSchedule ?? []).filter((s) => s.on !== false);
  return (
    <div className="fp-setup fi-extras">
      <button className="fp-row" onClick={() => setOpen(true)}>
        <span className="fi-ico">
          <CalendarCheck size={19} weight="bold" />
        </span>
        <span className="grow fi-extra-main">
          <span>{t('Расписание фокуса')}</span>
          <span className="small muted ellipsis">{slots.length ? slotTitle(slots[0]) + (slots.length > 1 ? ` · +${slots.length - 1}` : '') : t('Напомним начать в нужное время')}</span>
        </span>
        <CaretRight size={15} weight="bold" className="fp-caret" />
      </button>
      <button className="fp-row fi-row-top" onClick={onBreath}>
        <span className="fi-ico">
          <Wind size={19} weight="bold" />
        </span>
        <span className="grow fi-extra-main">
          <span>{t('Дыхание 1 мин')}</span>
          <span className="small muted ellipsis">{t('Успокоиться и собраться')}</span>
        </span>
        <CaretRight size={15} weight="bold" className="fp-caret" />
      </button>
      {open && <ScheduleSheet data={data} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ScheduleSheet({ data, onClose }: { data: TasksData; onClose: () => void }) {
  const [first] = useState(() => structuredClone(data.prefs.focusSchedule ?? []));
  const [list, setList] = useState<FocusSlot[]>(first);
  const dirty = !sameSlots(list, first);
  const patch = (id: string, p: Partial<FocusSlot>) => setList((l) => l.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const toggleDay = (s: FocusSlot, d: number) => patch(s.id, { days: s.days.includes(d) ? s.days.filter((x) => x !== d) : [...s.days, d] });
  const save = async () => {
    if (list.some((s) => s.on !== false && !s.days.length)) return toast(t('Выберите хотя бы один день'));
    const clean = list.map((s) => ({ ...s, days: [...s.days].sort(), minutes: Math.max(1, s.minutes) }));
    setPrefs({ focusSchedule: clean.length ? clean : undefined });
    onClose();
    // уведомления нужны, чтобы расписание сработало
    if (clean.some((s) => s.on !== false) && (await notifyPermission().catch(() => 'unsupported')) === 'prompt') await requestNotifyPermission().catch(() => undefined);
  };
  return (
    <Sheet title={t('Расписание фокуса')} size="tall" width={500} className="fi-sched" onClose={onClose} dirty={dirty} onSave={() => void save()} primary={{ label: t('Сохранить'), onClick: () => void save() }}>
      <p className="fi-note">{t('В это время придёт «Время фокуса» с кнопкой «Начать»: она запустит таймер. Если таймер уже идёт, напоминания не будет.')}</p>
      {list.map((s) => (
        <div key={s.id} className={'fi-slot' + (s.on === false ? ' is-off' : '')}>
          <div className="fi-days" role="group" aria-label={t('Дни недели')}>
            {WEEK.map((d) => (
              <button key={d} type="button" className={'fi-day' + (s.days.includes(d) ? ' active' : '')} aria-pressed={s.days.includes(d)} onClick={() => toggleDay(s, d)}>
                {WD[d]}
              </button>
            ))}
          </div>
          <TimeField label={t('Время')} value={s.time} onChange={(v) => v && patch(s.id, { time: v })} />
          <div className="fx-set-row">
            <span className="fx-set-label">{t('Длительность')}</span>
            <Stepper label={t('Длительность')} value={s.minutes} min={5} max={180} step={5} format={(v) => t('{n} мин', { n: v })} onChange={(v) => patch(s.id, { minutes: v })} />
          </div>
          <div className="fi-slot-foot">
            <SwitchLine label={t('Включено')} checked={s.on !== false} onChange={(v) => patch(s.id, { on: v ? undefined : false })} />
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setList((l) => l.filter((x) => x.id !== s.id))} aria-label={t('Удалить запись расписания')}>
              <Trash size={16} weight="bold" /> {t('Удалить')}
            </button>
          </div>
        </div>
      ))}
      {list.length < MAX_SLOTS && (
        <button type="button" className="btn fi-add" onClick={() => setList((l) => [...l, { id: uid(), ...SLOT_DEFAULT, days: [...SLOT_DEFAULT.days] }])}>
          <Plus size={16} weight="bold" /> {t('Добавить время')}
        </button>
      )}
    </Sheet>
  );
}
