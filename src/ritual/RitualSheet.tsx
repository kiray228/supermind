/**
 * Ритуал дня (как у Sunsama): утром — разобрать хвосты, проверить, помещается ли день, задать план недели и настрой;
 * вечером — итоги дня, несделанное на завтра, привычки и запись «как прошёл день». Пара минут, по шагам.
 * Шаги собираются при открытии: пустые (нет просроченных, все привычки отмечены) пропускаются.
 */
import { useMemo, useState } from 'react';
import { CalendarBlank, Check, Clock, ClockClockwise, Plus, WarningCircle } from '@phosphor-icons/react';
import type { PlannerData, PlannerDay } from '../types';
import { Sheet } from '../ui/sheet/Sheet';
import { Field } from '../ui/kit/Field';
import { Chip, ChipRow } from '../ui/kit/Chip';
import { hapticSelect, hapticTick } from '../ui/haptics';
import { toast } from '../store/appStore';
import { openQuickAdd, rescheduleTasks, useTasks } from '../tasks/store';
import { isActive, whenLabel, type TaskItem } from '../tasks/model';
import { bulkWhen } from '../tasks/bulk';
import { habitsForDay, type BriefHabit } from '../assistant/briefing';
import { bumpHabitOn, toggleHabitOn } from '../habits/store';
import { durationLabel } from '../habits/model';
import { useFinance } from '../finance/store';
import { fmtMoney, summarize } from '../finance/model';
import { openTxSheet } from '../finance/ui/state';
import { focusPerDay, tasksPerDay } from '../review/weekly';
import { useDayItems } from '../views/today/useDayItems';
import { busyBooks, shiftBusy } from '../shifts/model';
import { PlaceSheet } from '../views/today/PlaceSheet';
import { DayUnloadSheet } from '../views/today/UnloadSheet';
import { addDaysYmd, fromYmd } from '../utils/mapTasks';
import { promptsFor } from '../journal/prompts';
import { MOODS } from '../journal/moods';
import { t, tn } from '../i18n/index';
import { clockLabel, dayLoad, isOverloaded, placeable } from './load';
import { appendText, mondayOfYmd, planFromDrafts, weekPlanOf, withRitual, type PlanDraft, type RitualPart } from './model';
import { saveWeekPlan, updatePlannerDay } from './day';
import { weekDrafts, WeekFields } from './WeekFields';
import './ritual.css';

type Step = 'late' | 'plan' | 'week' | 'mind' | 'review' | 'habits' | 'mood';

const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

export function RitualSheet({ part, today, planner, onClose }: { part: RitualPart; today: string; planner: PlannerData | null; onClose: () => void }) {
  const data = useTasks((s) => s.data);
  const fin = useFinance((s) => s.data);
  const tasks = useMemo(() => (data ? data.tasks.filter(isActive) : []), [data]);
  const overdue = useMemo(() => tasks.filter((x) => x.date && x.date < today).sort((a, b) => a.date!.localeCompare(b.date!)), [tasks, today]);
  const todays = useMemo(() => tasks.filter((x) => x.date === today), [tasks, today]);
  const habits = useMemo(() => habitsForDay(planner, today), [planner, today]);
  const day: PlannerDay | undefined = planner?.days?.[today];

  // шаги — один раз при открытии: разобранное по ходу не убирает шаг из-под ног
  const [steps] = useState<Step[]>(() => {
    if (part === 'am') {
      const out: Step[] = [];
      if (overdue.length) out.push('late');
      out.push('plan');
      const wd = (fromYmd(today).getDay() + 6) % 7;
      if (wd <= 2 && !weekPlanOf(planner?.days, today).length) out.push('week');
      out.push('mind');
      return out;
    }
    const out: Step[] = ['review'];
    if (habits.some((h) => !h.done)) out.push('habits');
    out.push('mood');
    return out;
  });
  const [i, setI] = useState(0);
  const step = steps[i];
  const last = i === steps.length - 1;

  // ответы
  const [prompt] = useState(() => promptsFor(part === 'am' ? 'morning' : 'evening', today, 1)[0] ?? (part === 'am' ? t('Что сделает этот день хорошим?') : t('Что сегодня получилось?')));
  const [answer, setAnswer] = useState('');
  const [mood, setMood] = useState<string | undefined>(day?.mood);
  const [week, setWeek] = useState<PlanDraft[]>(() => weekDrafts());
  const [busy, setBusy] = useState(false);

  const next = () => {
    hapticSelect();
    if (last) void finish();
    else setI((n) => Math.min(steps.length - 1, n + 1));
  };
  const back = () => {
    if (i === 0) return false;
    setI((n) => n - 1);
    return true;
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const monday = mondayOfYmd(today);
      const plan = planFromDrafts(week, []);
      if (plan.length) await saveWeekPlan(monday, plan);
      const note = answer.trim() ? `${prompt}\n${answer.trim()}` : '';
      await updatePlannerDay(today, (d) => {
        let out = withRitual(d, part, Date.now());
        if (note) out = { ...out, journal: appendText(out.journal ?? '', note) };
        if (part === 'pm' && mood !== d.mood) out = { ...out, mood };
        return out;
      });
      toast(part === 'am' ? t('День спланирован. Удачи!') : t('День закрыт. Хорошего вечера!'));
      onClose();
    } catch {
      toast(t('Не удалось сохранить'));
      setBusy(false);
    }
  };

  const titles: Record<Step, [string, string]> = {
    late: [t('Хвосты с прошлых дней'), t('Решите, что с ними: сегодня, завтра или без даты')],
    plan: [t('План на сегодня'), t('Помещается ли день — и что можно отложить')],
    week: [t('План недели'), t('Три главных результата к воскресенью')],
    mind: [t('Настрой на день'), t('Одна строка — допишется в дневник дня')],
    review: [t('Итоги дня'), t('Что сделано и что перенести на завтра')],
    habits: [t('Привычки'), t('Отметьте, что успели')],
    mood: [t('Как прошёл день'), t('Настроение и пара строк в дневник')],
  };
  const [title, sub] = titles[step];

  return (
    <Sheet
      title={part === 'am' ? t('Утро: план дня') : t('Вечер: закрыть день')}
      size="tall"
      width={520}
      className="rt-sheet"
      onClose={onClose}
      back={back}
      locked={busy}
      dirty={!!answer.trim() || week.some((w) => w.text.trim())}
      secondary={i > 0 ? { label: t('Назад'), onClick: () => back() } : undefined}
      primary={{ label: last ? t('Готово') : t('Дальше'), onClick: next, busy }}
    >
      <div className="rt-steps" aria-label={t('Шаг {n} из {total}', { n: i + 1, total: steps.length })} role="img">
        {steps.map((s, k) => (
          <i key={s} className={k < i ? 'done' : k === i ? 'cur' : ''} />
        ))}
      </div>
      <h3 className="rt-title">{title}</h3>
      <p className="rt-sub">{sub}</p>

      {step === 'late' && <LateStep tasks={overdue} onDone={next} />}
      {step === 'plan' && <PlanStep today={today} />}
      {step === 'week' && <WeekFields drafts={week} onChange={setWeek} />}
      {step === 'mind' && <Field label={prompt} multiline value={answer} placeholder={t('Например: закончить главное до обеда')} onChange={setAnswer} />}
      {step === 'review' && <ReviewStep today={today} todays={todays} habits={habits} fin={fin} data={data} />}
      {step === 'habits' && <HabitsStep habits={habits} planner={planner} today={today} />}
      {step === 'mood' && (
        <>
          <div className="rt-moods" role="group" aria-label={t('Настроение')}>
            {MOODS.map((m) => (
              <button
                key={m.e}
                type="button"
                className={`rt-mood${mood === m.e ? ' on' : ''}`}
                aria-pressed={mood === m.e}
                aria-label={m.name}
                title={m.name}
                onClick={() => {
                  hapticTick();
                  setMood(mood === m.e ? undefined : m.e);
                }}
              >
                {m.e}
              </button>
            ))}
          </div>
          {mood && <div className="rt-mood-name">{MOODS.find((m) => m.e === mood)?.name}</div>}
          <Field label={prompt} multiline value={answer} placeholder={t('Пара строк для себя')} onChange={setAnswer} />
        </>
      )}
    </Sheet>
  );
}

// ---------- Утро ----------

/** Просроченные: все выбраны, перенос одним касанием; разобрали — следующий шаг */
function LateStep({ tasks, onDone }: { tasks: TaskItem[]; onDone: () => void }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const picked = tasks.filter((x) => !off.has(x.id));
  const move = (to: 'today' | 'tomorrow' | 'none') => {
    if (!picked.length) return;
    if (rescheduleTasks(picked.map((x) => x.id), to) && picked.length === tasks.length) onDone();
    setOff(new Set());
  };
  if (!tasks.length) return <p className="rt-empty">{t('Всё разобрано 👍')}</p>;
  return (
    <>
      <ChipRow label={t('Перенести')}>
        <Chip selected onClick={() => move('today')}>
          {t('На сегодня')}
        </Chip>
        <Chip onClick={() => move('tomorrow')}>{t('Завтра')}</Chip>
        <Chip onClick={() => move('none')}>{t('Без даты')}</Chip>
      </ChipRow>
      <div className="ovs-list rt-list" role="group" aria-label={t('Просрочено')}>
        {tasks.map((x) => {
          const on = !off.has(x.id);
          return (
            <button
              key={x.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              className="ovs-row"
              onClick={() => {
                hapticTick();
                const s = new Set(off);
                if (!s.delete(x.id)) s.add(x.id);
                setOff(s);
              }}
            >
              <span className={`ovs-check${on ? ' on' : ''}`} aria-hidden="true">
                {on && <Check size={14} weight="bold" />}
              </span>
              <span className="ovs-text">
                <b>{x.title || t('Без названия')}</b>
                <small>{whenLabel(x)}</small>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** План дня: загрузка до конца дня, дела по порядку, «Разгрузить…» и «Добавить задачу» */
function PlanStep({ today }: { today: string }) {
  const [now] = useState(() => Date.now());
  const by = useDayItems(today, today, today, now);
  const dayEnd = useTasks((s) => s.data?.prefs.dayEnd);
  const [unload, setUnload] = useState(false);
  const [placing, setPlacing] = useState(false);
  // события (№13) тоже занимают время дня — как встречи телефона
  const items = useMemo(() => (by[today] ?? []).filter((it) => !it.done && (it.kind === 'task' || it.kind === 'map' || it.kind === 'phone' || it.kind === 'event')), [by, today]);
  const nm = nowMin();
  const shiftData = useTasks((s) => s.data);
  const load = dayLoad(items, nm, dayEnd, shiftBusy(busyBooks(shiftData), today));
  const onShift = load.shifts.length > 0;
  const heavy = isOverloaded(load);
  const pct = load.free > 0 ? Math.min(1, load.planned / load.free) : load.planned > 0 ? 1 : 0;
  const sorted = [...items].sort((a, b) => (a.start ?? 1e5) - (b.start ?? 1e5));
  return (
    <>
      <div className={`rt-load${heavy ? ' heavy' : ''}`}>
        <div className="rt-load-row">
          {heavy ? <WarningCircle size={18} weight="fill" aria-hidden="true" /> : <Clock size={18} weight="bold" aria-hidden="true" />}
          <span className="grow">
            {load.planned === 0
              ? onShift
                ? t('Дел на сегодня нет, только смена')
                : t('Дел на сегодня нет — до {end} всё время ваше', { end: clockLabel(load.end) })
              : onShift
                ? t('Дел на {planned} · вне смены до {end} свободно {free}', { planned: durationLabel(load.planned), end: clockLabel(load.end), free: durationLabel(load.free) })
              : t('Дел на {planned} · до {end} свободно {free}', { planned: durationLabel(load.planned), end: clockLabel(load.end), free: durationLabel(load.free) })}
          </span>
        </div>
        <div className="rt-bar" aria-hidden="true">
          <i style={{ width: `${Math.round(pct * 100)}%` }} />
        </div>
        {heavy && (
          <div className="rt-load-row">
            <span className="grow">{t('Не помещается {time} — лучше отложить неважное', { time: durationLabel(load.over) })}</span>
            <button type="button" className="td-link" onClick={() => setUnload(true)}>
              {t('Разгрузить…')}
            </button>
          </div>
        )}
      </div>
      {sorted.length > 0 && (
        <ul className="rt-plan">
          {sorted.slice(0, 8).map((it) => (
            <li key={it.key}>
              <span className="rt-plan-t">{it.start != null ? clockLabel(it.start) : '·'}</span>
              <span className="rt-plan-x">{it.title}</span>
            </li>
          ))}
          {sorted.length > 8 && <li className="rt-plan-more">{t('и ещё {n}', { n: sorted.length - 8 })}</li>}
        </ul>
      )}
      {placeable(by[today] ?? []).length > 0 && (
        <button type="button" className="rt-add" onClick={() => setPlacing(true)}>
          <ClockClockwise size={16} weight="bold" aria-hidden="true" /> {t('Разложить по времени')}
        </button>
      )}
      <button type="button" className="rt-add" onClick={() => openQuickAdd({ hintDate: today })}>
        <Plus size={16} weight="bold" aria-hidden="true" /> {t('Добавить задачу на сегодня')}
      </button>
      {placing && <PlaceSheet day={today} items={by[today] ?? []} nowMin={nm} onClose={() => setPlacing(false)} />}
      {unload && <DayUnloadSheet day={today} items={by[today] ?? []} load={load} nowMin={nm} onClose={() => setUnload(false)} />}
    </>
  );
}

// ---------- Вечер ----------

function ReviewStep({
  today,
  todays,
  habits,
  fin,
  data,
}: {
  today: string;
  todays: TaskItem[];
  habits: BriefHabit[];
  fin: ReturnType<typeof useFinance.getState>['data'];
  data: ReturnType<typeof useTasks.getState>['data'];
}) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const done = useMemo(() => tasksPerDay(data).get(today) ?? 0, [data, today]);
  const focus = useMemo(() => Math.round(focusPerDay(data).get(today) ?? 0), [data, today]);
  const hDone = habits.filter((h) => h.done).length;
  const spent = useMemo(() => (fin ? summarize(fin, { from: today, to: today }).expense : 0), [fin, today]);
  const left = todays.filter((x) => !x.done);
  const picked = left.filter((x) => !off.has(x.id));
  const toTomorrow = () => {
    if (!picked.length) return;
    hapticSelect();
    bulkWhen(
      picked.map((x) => x.id),
      { date: addDaysYmd(today, 1) },
      t('Перенесено'),
    );
    setOff(new Set());
  };
  const noDate = () => {
    if (!picked.length) return;
    hapticSelect();
    rescheduleTasks(
      picked.map((x) => x.id),
      'none',
    );
    setOff(new Set());
  };
  return (
    <>
      <div className="rt-tiles">
        <div className="rt-tile">
          <b>{done}</b>
          <span>{tn(done, 'задача сделана', 'задачи сделаны', 'задач сделано')}</span>
        </div>
        <div className="rt-tile">
          <b>{focus ? durationLabel(focus) : '—'}</b>
          <span>{t('фокус')}</span>
        </div>
        {habits.length > 0 && (
          <div className="rt-tile">
            <b>
              {hDone}/{habits.length}
            </b>
            <span>{t('привычки')}</span>
          </div>
        )}
        {fin && (
          <button type="button" className="rt-tile rt-tile-btn" onClick={() => openTxSheet({ preset: { type: 'expense' } })}>
            <b>{spent ? '−' + fmtMoney(spent, fin.prefs.mainCurrency, { compact: true }) : '+'}</b>
            <span>{spent ? t('траты') : t('записать траты')}</span>
          </button>
        )}
      </div>
      {left.length > 0 ? (
        <>
          <div className="rt-sec">
            {t('Не сделано сегодня · {n}', { n: left.length })}
          </div>
          <ChipRow label={t('Перенести')}>
            <Chip selected icon={<CalendarBlank size={18} weight="bold" aria-hidden="true" />} onClick={toTomorrow}>
              {t('На завтра')}
            </Chip>
            <Chip onClick={noDate}>{t('Без даты')}</Chip>
          </ChipRow>
          <div className="ovs-list rt-list" role="group" aria-label={t('Не сделано сегодня')}>
            {left.map((x) => {
              const on = !off.has(x.id);
              return (
                <button
                  key={x.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  className="ovs-row"
                  onClick={() => {
                    hapticTick();
                    const s = new Set(off);
                    if (!s.delete(x.id)) s.add(x.id);
                    setOff(s);
                  }}
                >
                  <span className={`ovs-check${on ? ' on' : ''}`} aria-hidden="true">
                    {on && <Check size={14} weight="bold" />}
                  </span>
                  <span className="ovs-text">
                    <b>{x.title || t('Без названия')}</b>
                    {x.time && <small className="uls-meta">{x.time}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="rt-empty">{todays.length ? t('Всё, что было на сегодня, сделано 🎉') : t('На сегодня задач не было')}</p>
      )}
    </>
  );
}

function HabitsStep({ habits, planner, today }: { habits: BriefHabit[]; planner: PlannerData | null; today: string }) {
  const tap = async (b: BriefHabit) => {
    const h = planner?.habits?.find((x) => x.id === b.id);
    if (!h) return;
    hapticTick();
    try {
      if (b.target && b.target > 1) {
        if ((b.count ?? 0) < b.target) await bumpHabitOn(h, today, 1);
      } else await toggleHabitOn(h, today);
    } catch {
      toast(t('Не удалось отметить привычку'));
    }
  };
  return (
    <div className="rt-habits">
      {habits.map((h) => (
        <button key={h.id} type="button" className={`rt-habit${h.done ? ' on' : ''}`} style={{ ['--hc' as string]: h.color }} aria-pressed={h.done} onClick={() => void tap(h)}>
          <span className="rt-habit-ic" aria-hidden="true">
            {h.done ? <Check size={16} weight="bold" /> : h.icon || h.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="rt-habit-x">{h.name}</span>
          {h.target && h.target > 1 && (
            <small>
              {h.count ?? 0}/{h.target}
            </small>
          )}
        </button>
      ))}
    </div>
  );
}
