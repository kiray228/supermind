/**
 * «Сегодня» — главный экран телефона: календарь с планом выбранного дня, «Сейчас» с фокусом, привычки дня и деньги за день.
 * Блоки открывают свой раздел целиком (календарь, привычки, финансы, задачи).
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle, MagnifyingGlass, Microphone, Note, Plant, Play, Wallet } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import { useApp } from '../store/appStore';
import { ensureTasks, openQuickAdd, openTask, useTasks } from '../tasks/store';
import { openVoice } from '../voice/state';
import { FirstSteps } from '../onboarding/FirstSteps';
import { useFirstSteps } from '../onboarding/useFirstSteps';
import { createThing } from '../ui/createActions';
import { activeHabits, activeQuitHabits } from '../habits/model';
import { isMine, minutesOf, type TaskItem } from '../tasks/model';
import { todayYmd } from '../utils/mapTasks';
import { loadPlanner } from '../store/db';
import type { Habit, PlannerData } from '../types';
import { habitsForDay, type BriefHabit } from '../assistant/briefing';
import { bumpHabitOn, toggleHabitOn } from '../habits/store';
import { suggestPart, unfinished } from '../habits/routine';
import { openRoutine, startLabel, useRun } from '../habits/routineStore';
import { ensureFinance, useFinance } from '../finance/store';
import { fmtMoney, fmtPerDay, summarize } from '../finance/model';
import { todayMoney, type TodayMoney } from '../finance/todayMoney';
import { openTxSheet } from '../finance/ui/state';
import { openSearch } from '../search/state';
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { haptic } from '../editor/touch';
import { CalendarCard } from './today/CalendarCard';
import { RitualCard } from '../ritual/RitualCard';
import { QuickRow } from '../nav/QuickRow';
import { WeekPlanCard } from '../ritual/WeekPlan';
import { weekPlanOf } from '../ritual/model';
import { TodayGoals } from '../goals/ui/TodayGoals';
import { OnThisDayCard } from '../journal/OnThisDay';
import { YearCard } from '../year/YearCard';
import { useYearInvite } from '../year/useYear';
import { TodayPlanet } from '../planet/ui/TodayPlanet';
import './today.css';
import './finance.css';

const TxSheet = lazy(() => import('../finance/ui/TxSheet').then((m) => ({ default: m.TxSheet })));

const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/** Сегодняшняя дата, обновляется после полуночи */
function useTodayYmd(): string {
  const [t, setT] = useState(todayYmd);
  useEffect(() => {
    const id = setInterval(() => setT(todayYmd()), 60_000);
    return () => clearInterval(id);
  }, []);
  return t;
}

/** Данные привычек (Ежедневник): читаются заново после любой отметки */
function usePlanner(): PlannerData | null {
  const [p, setP] = useState<PlannerData | null>(null);
  useEffect(() => {
    const load = () => void loadPlanner().then(setP).catch(() => undefined);
    load();
    window.addEventListener('sm-planner-changed', load);
    return () => window.removeEventListener('sm-planner-changed', load);
  }, []);
  return p;
}

export default function Today() {
  const today = useTodayYmd();
  const go = useApp((s) => s.go);
  const data = useTasks((s) => s.data);
  const planner = usePlanner();
  const fin = useFinance((s) => s.data);
  useEffect(() => {
    void ensureTasks();
    void ensureFinance().catch(() => undefined);
  }, []);

  const tasks = useMemo(() => (data ? data.tasks.filter(isMine) : []), [data]);
  const overdue = useMemo(() => tasks.filter((t) => t.date && t.date < today), [tasks, today]);
  const todays = useMemo(() => tasks.filter((t) => t.date === today), [tasks, today]);
  const timed = useMemo(() => todays.filter((t) => t.time).sort((a, b) => minutesOf(a.time!) - minutesOf(b.time!)), [todays]);
  const allDay = useMemo(() => todays.filter((t) => !t.time).sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.order - b.order), [todays]);
  const now = useMemo(() => pickNow(timed, allDay, overdue), [timed, allDay, overdue]);
  const habits = useMemo(() => habitsForDay(planner, today), [planner, today]);
  const money = useMemo(() => (fin ? todayMoney(fin, today) : null), [fin, today]);
  const spent = useMemo(() => (fin ? summarize(fin, { from: today, to: today }).expense : 0), [fin, today]);
  // новичку в пустой день — кнопки; карточка «Первые шаги» тогда свёрнута, чтобы не повторять их
  const { newcomer, card, settled } = useFirstSteps();
  // «План на год» в сезон: сверху, а когда там карточка ритуала — ниже, вместо приглашения к плану недели
  const year = useYearInvite(today, settled && !!planner);
  const [ritual, setRitual] = useState(false);
  const [dayEmpty, setDayEmpty] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  // шаг цели, который уже стоит в карточке «Неделя», в плане дня не повторяем (у новичка этой карточки нет)
  const week = useMemo(() => (newcomer ? [] : weekPlanOf(planner?.days, today)), [newcomer, planner, today]);
  const noHabits = !!planner && activeHabits(planner.habits).length === 0;
  const quits = activeQuitHabits(planner?.habits).length;

  return (
    <div className="page td-page">
      <div className="page-header">
        <h1 className="grow">{t('Сегодня')}</h1>
        <TodayPlanet />
        <button className="icon-btn" onClick={() => openSearch()} aria-label={t('Поиск по всему')} title={t('Поиск по всему')}>
          <MagnifyingGlass size={20} weight="bold" />
        </button>
      </div>
      <div className="page-body">
        <div className="td-wrap" ref={wrap}>
          <QuickRow newcomer={newcomer} today={today} />
          {!newcomer && <RitualCard planner={planner} today={today} onShow={setRitual} />}
          {year && !ritual && <YearCard invite={year} />}
          <CalendarCard
            around={wrap}
            today={today}
            tasks={tasks}
            onEmpty={setDayEmpty}
            goals={planner && <TodayGoals key={today} today={today} week={week} />}
            starter={newcomer && !(card && stepsOpen) ? <Starter today={today} /> : undefined}
          />
          {card && <FirstSteps data={card} compact={dayEmpty && !stepsOpen} onExpand={() => setStepsOpen(true)} />}
          {now && <NowCard task={now} />}
          {year && ritual && <YearCard invite={year} />}
          {!newcomer && <WeekPlanCard planner={planner} today={today} quiet={!!year} />}
          {planner && (habits.length > 0 ? <HabitsRow habits={habits} planner={planner} today={today} /> : <HabitsEmpty none={noHabits} quits={quits} />)}
          {!newcomer && <OnThisDayCard />}
          {fin && money?.used ? (
            <MoneyCard m={money} />
          ) : (
            <button className="td-money" onClick={() => go('finance')}>
              <span className="td-money-ico">
                <Wallet size={20} weight="fill" />
              </span>
              <span className="td-money-x">
                <small>{t('Деньги · сегодня')}</small>
                <b>{fin ? (spent ? '−' + fmtMoney(spent, fin.prefs.mainCurrency) : t('Трат нет')) : '…'}</b>
              </span>
              <span
                className="td-money-add"
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  openTxSheet({ preset: { type: 'expense' } });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    openTxSheet({ preset: { type: 'expense' } });
                  }
                }}
              >
                {t('+ трата')}
              </span>
              <CaretRight size={16} weight="bold" className="td-chev" />
            </button>
          )}
        </div>
      </div>
      {fin && (
        <Suspense fallback={null}>
          <TxSheet data={fin} />
        </Suspense>
      )}
    </div>
  );
}

/** Пустой день новичка: с чего начать */
function Starter({ today }: { today: string }) {
  return (
    <div className="td-start">
      <p>{t('На сегодня задач нет')}</p>
      <button className="btn btn-primary" onClick={() => openQuickAdd({ hintDate: today })}>
        <CheckCircle size={19} weight="bold" /> {t('Добавить задачу')}
      </button>
      <button className="btn btn-tinted" onClick={openVoice}>
        <Microphone size={19} weight="bold" /> {t('Сказать голосом')}
      </button>
    </div>
  );
}

/** Что делать сейчас: ближайшая по времени задача (началась или начнётся в течение часа), иначе самая важная */
function pickNow(timed: TaskItem[], allDay: TaskItem[], overdue: TaskItem[]): TaskItem | null {
  const m = nowMin();
  const soon = timed.find((t) => minutesOf(t.time!) + (t.duration ?? 30) >= m && minutesOf(t.time!) <= m + 60);
  if (soon) return soon;
  const pool = [...overdue, ...allDay];
  if (!pool.length) return timed.find((t) => minutesOf(t.time!) >= m) ?? null;
  return pool.reduce((a, b) => ((b.priority || 0) > (a.priority || 0) ? b : a));
}

function NowCard({ task }: { task: TaskItem }) {
  const start = async () => {
    try {
      const { useFocus } = await import('../tasks/focusTimer');
      const f = useFocus.getState();
      f.setTask(task.id);
      f.start();
      useApp.getState().go('focus');
    } catch {
      toast(t('Таймер фокуса недоступен'));
    }
  };
  return (
    <div className="td-now">
      <button className="td-now-x" onClick={() => openTask(task.id)}>
        <small>{t('Сейчас')}{task.time ? ' · ' + task.time : ''} · {t('фокус 25 мин')}</small>
        <b>{task.title || t('Без названия')}</b>
      </button>
      <button className="td-play" onClick={() => void start()} aria-label={t('Начать фокус')}>
        <Play size={18} weight="fill" />
      </button>
    </div>
  );
}

function HabitsRow({ habits, planner, today }: { habits: BriefHabit[]; planner: PlannerData | null; today: string }) {
  const go = useApp((s) => s.go);
  const [noteId, setNoteId] = useState<string | null>(null);
  const done = habits.filter((h) => h.done).length;
  const opened = habits.slice(0, 8).find((h) => h.id === noteId && h.note);
  // «Начать утро»: пройти привычки части дня подряд, с таймером; начатое сегодня — «Продолжить»
  const run = useRun();
  const start = useMemo(() => {
    const days = planner?.days ?? {};
    const list = activeHabits(planner?.habits);
    if (run && run.part !== 'one' && unfinished(run, days, list, today)) return { part: run.part, going: true };
    const part = suggestPart(days, list, today, new Date().getHours());
    return part && { part, going: false };
  }, [planner, run, today]);
  const tap = async (b: BriefHabit) => {
    const h = (planner?.habits as Habit[] | undefined)?.find((x) => x.id === b.id);
    if (!h) return;
    haptic(10);
    try {
      if (b.target && b.target > 1) {
        // счётчик: +1 до цели; дошли до цели — сбросить можно только в разделе
        if ((b.count ?? 0) >= b.target) return go('habits');
        await bumpHabitOn(h, today, 1);
      } else await toggleHabitOn(h, today);
    } catch {
      toast(t('Не удалось отметить привычку'));
    }
  };
  return (
    <section className="td-card">
      <div className="td-card-h">
        <span>
          {t('Привычки · {done} из {total}', { done, total: habits.length })}
        </span>
        {start && (
          <button className="td-link td-habits-go" onClick={() => void openRoutine(start.part)} title={t('Привычки подряд, с таймером')}>
            <Play size={13} weight="fill" /> {startLabel(start.part, start.going)}
          </button>
        )}
        <button className="td-link" onClick={() => go('habits')}>
          {t('Все')}
        </button>
      </div>
      <div className="td-habits">
        {habits.slice(0, 8).map((h) => {
          const pct = h.target && h.target > 1 ? Math.min(1, (h.count ?? 0) / h.target) : h.done ? 1 : 0;
          return (
            <div key={h.id} className="td-habit-cell">
            <button className={`td-habit${h.done ? ' is-done' : ''}`} onClick={() => void tap(h)} aria-pressed={h.done} aria-label={`${h.name}${h.done ? t(', выполнено') : ''}`}>
              <span className="td-ring" style={{ ['--c' as string]: h.color }}>
                <svg viewBox="0 0 44 44" aria-hidden="true">
                  <circle cx="22" cy="22" r="19" className="td-ring-track" />
                  <circle cx="22" cy="22" r="19" className="td-ring-bar" strokeDasharray={`${(pct * 119.4).toFixed(1)} 200`} opacity={pct > 0 ? 1 : 0} />
                </svg>
                <span className="td-ring-ico">{h.done ? '✓' : h.icon || h.name.slice(0, 1).toUpperCase()}</span>
              </span>
              <span className="td-habit-name">{h.name}</span>
              {h.target && h.target > 1 && (
                <small>
                  {h.count ?? 0}/{h.target}
                </small>
              )}
            </button>
            {h.note && (
              <button className={`td-habit-note${noteId === h.id ? ' on' : ''}`} onClick={() => setNoteId(noteId === h.id ? null : h.id)} aria-expanded={noteId === h.id} aria-label={t('Описание: {name}', { name: h.name })} title={t('Описание')}>
                <Note size={12} weight="fill" aria-hidden />
              </button>
            )}
            </div>
          );
        })}
      </div>
      {opened && (
        <div className="td-habit-notetext" style={{ ['--c' as string]: opened.color }}>
          <b>{opened.icon ? `${opened.icon} ` : ''}{opened.name}</b>
          {opened.note}
        </div>
      )}
    </section>
  );
}

const openExpense = () => openTxSheet({ preset: { type: 'expense' } });

/** Карточка денег: доступно на счетах, сводка месяца, бюджет; вся карточка открывает «Финансы» */
function MoneyCard({ m }: { m: TodayMoney }) {
  const go = useApp((s) => s.go);
  const { main } = m;
  const bar = m.income + m.expense;
  const inShare = bar > 0 ? Math.max(4, Math.min(96, (m.income / bar) * 100)) : 50;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const act = (fn: () => void) => ({
    onClick: (e: React.MouseEvent) => {
      stop(e);
      fn();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        stop(e);
        fn();
      }
    },
  });
  return (
    <div
      className="td-card td-fin"
      role="button"
      tabIndex={0}
      onClick={() => go('finance')}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          go('finance');
        }
      }}
    >
      <div className="td-card-h">
        <span className="td-fin-t">
          <Wallet size={16} weight="fill" /> {t('Деньги')}
        </span>
        <span className="td-fin-acts">
          <span className="td-money-add" role="button" tabIndex={0} {...act(openExpense)}>
            {t('+ трата')}
          </span>
          <span className="td-fin-all" role="button" tabIndex={0} {...act(() => go('finance'))}>
            {t('Все')}
            <CaretRight size={13} weight="bold" />
          </span>
        </span>
      </div>
      <div className="td-fin-av">
        <small>{t('Доступно')}</small>
        {'total' in m.available ? (
          <b className={m.available.total < 0 ? 'fn-neg' : undefined}>{fmtMoney(m.available.total, m.available.cur, { compact: true })}</b>
        ) : (
          <b className="td-fin-multi">
            {Object.entries(m.available.totals)
              .map(([cur, v]) => fmtMoney(v, cur, { compact: true }))
              .join(' · ')}
          </b>
        )}
      </div>
      <div className="td-fin-bar" aria-hidden="true">
        <i style={{ width: inShare + '%' }} />
      </div>
      <div className="td-fin-row">
        <span>
          <small>{t('Доходы')}</small>
          <b className="fn-pos">{fmtMoney(m.income, main, { compact: true })}</b>
        </span>
        <span>
          <small>{t('Расходы')}</small>
          <b className="td-fin-exp">{fmtMoney(m.expense, main, { compact: true })}</b>
        </span>
        <span>
          <small>{t('Итого')}</small>
          <b className={m.net < 0 ? 'fn-neg' : 'fn-pos'}>{fmtMoney(m.net, main, { sign: true, compact: true })}</b>
        </span>
      </div>
      <div className="td-fin-foot">
        {m.budget && (
          <span className={m.budget.left < 0 ? 'fn-neg' : undefined}>
            {m.budget.left < 0
              ? t('Бюджет на месяц превышен на {amount}', { amount: fmtMoney(-m.budget.left, main, { compact: true }) })
              : t('Бюджет: осталось {amount}', { amount: fmtMoney(m.budget.left, main, { compact: true }) })}
            {m.budget.perDay !== null && m.budget.left > 0 && ` · ${t('{amount} в день', { amount: fmtPerDay(m.budget.perDay, main, { compact: true }) })}`}
          </span>
        )}
        <span>{m.spentToday ? t('Сегодня потрачено {amount}', { amount: fmtMoney(m.spentToday, main, { compact: true }) }) : t('Сегодня трат нет')}</span>
        {m.topCategory && <span>{t('Больше всего: {cat}', { cat: `${m.topCategory.emoji} ${m.topCategory.name}` })}</span>}
      </div>
    </div>
  );
}

/** Привычек нет совсем или на сегодня ни одной: подсказка и кнопка завести */
function HabitsEmpty({ none, quits }: { none: boolean; quits: number }) {
  const go = useApp((s) => s.go);
  return (
    <section className="td-card">
      <div className="td-card-h">
        <span>{t('Привычки')}</span>
        {(!none || quits > 0) && (
          <button className="td-link" onClick={() => go('habits')}>
            {t('Все')}
          </button>
        )}
      </div>
      <div className="td-habits-empty">
        <p>{none ? t('Здесь будут ваши привычки — отмечайте их одним касанием') : t('На сегодня привычек нет')}</p>
        {/* новичку — раздел с готовыми привычками в одно касание, остальным — сразу окно новой */}
        <button className="btn btn-tinted" onClick={() => (none ? go('habits') : void createThing('habit'))}>
          <Plant size={19} weight="bold" /> {t('Завести привычку')}
        </button>
      </div>
    </section>
  );
}
