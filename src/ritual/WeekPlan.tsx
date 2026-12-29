/**
 * План недели (как «главные результаты» у Sunsama): до трёх результатов на неделю — в начале недели,
 * отметка «получилось» по ходу и проверка в «Итогах недели».
 */
import { useEffect, useState } from 'react';
import { Check, Target, X } from '@phosphor-icons/react';
import type { PlannerData, WeekGoal } from '../types';
import { Sheet } from '../ui/sheet/Sheet';
import { hapticTick } from '../ui/haptics';
import { toast } from '../store/appStore';
import { addDaysYmd, fromYmd, todayYmd } from '../utils/mapTasks';
import { weekLabel } from '../review/weekly';
import { t } from '../i18n/index';
import { ensureGoals, markStep, useGoals } from '../goals/store';
import { weekWithSteps } from '../goals/today';
import { useTaskLookup } from '../goals/ui/parts';
import { ensureTasks, useTasks } from '../tasks/store';
import { mondayOfYmd, planFromDrafts, weekPlanOf, weekPlanScore, type PlanDraft } from './model';
import { saveWeekPlan, toggleWeekGoal, updatePlannerDay } from './day';
import { weekDrafts, WeekFields } from './WeekFields';
import './ritual.css';

const HIDE_KEY = 'sm-weekplan-hidden';

const hiddenFor = (monday: string) => {
  try {
    return localStorage.getItem(HIDE_KEY) === monday;
  } catch {
    return false;
  }
};

/**
 * План недели с отметками из целей: шаг закрыли в цели — результат отмечен и здесь. Расхождение дописывается в план,
 * чтобы «Итоги недели» и другие устройства видели то же. Прошлые недели не пересчитываются.
 */
function useWeekList(planner: PlannerData | null, monday: string): WeekGoal[] {
  const stored = weekPlanOf(planner?.days, monday);
  const linked = stored.some((w) => w.goalId && w.stepId) && monday >= mondayOfYmd(todayYmd());
  const goals = useGoals((s) => (linked ? s.data : null));
  const loaded = useTasks((s) => !!s.data);
  const look = useTaskLookup();
  useEffect(() => {
    if (!linked) return;
    void ensureGoals().catch(() => undefined);
    void ensureTasks();
  }, [linked]);
  const list = goals && loaded ? weekWithSteps(stored, goals, look) : stored;
  const diff = list.map((w, i) => (!!w.done === !!stored[i].done ? '' : w.id + (w.done ? '+' : '-'))).join('');
  useEffect(() => {
    if (!diff) return;
    // не сразу: вдруг отметку тут же отменят
    const timer = setTimeout(() => void updatePlannerDay(monday, (d) => ({ ...d, week: weekWithSteps(d.week ?? [], goals, look) })).catch(() => undefined), 600);
    return () => clearTimeout(timer);
  }, [diff, monday, goals, look]);
  return list;
}

/** Поля плана: три строки; сохраняет `onSaved` (лист закрывается сам) */
export function WeekPlanSheet({ monday, initial, onClose }: { monday: string; initial: WeekGoal[]; onClose: () => void }) {
  const [drafts, setDrafts] = useState<PlanDraft[]>(() => weekDrafts(initial));
  const [busy, setBusy] = useState(false);
  const dirty = drafts.some((x, i) => x.text.trim() !== (initial[i]?.text ?? '') || x.stepId !== initial[i]?.stepId);
  const thisWeek = monday === mondayOfYmd(todayYmd());
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const list = planFromDrafts(drafts, initial);
      await saveWeekPlan(monday, list);
      toast(list.length ? t('План недели сохранён') : t('План недели очищен'));
      onClose();
    } catch {
      toast(t('Не удалось сохранить план'));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={thisWeek ? t('План недели') : t('План на {week}', { week: weekLabel(monday) })}
      width={480}
      className="wp-sheet"
      onClose={onClose}
      dirty={dirty}
      onSave={() => void save()}
      locked={busy}
      primary={{ label: t('Сохранить'), onClick: () => void save(), busy }}
    >
      <p className="wp-lead">{t('Три главных результата — что должно быть сделано к воскресенью. Не задачи, а итог: «отчёт сдан», а не «поработать над отчётом».')}</p>
      <WeekFields drafts={drafts} onChange={setDrafts} autoFocus={!initial.length} />
    </Sheet>
  );
}

/** Строки плана с отметкой «получилось» */
export function WeekGoalRows({ monday, list }: { monday: string; list: WeekGoal[] }) {
  const flip = async (g: WeekGoal) => {
    hapticTick();
    try {
      // результат из шага цели закрывает и сам шаг
      if (g.goalId && g.stepId) {
        await Promise.all([ensureGoals(), ensureTasks()]).catch(() => undefined);
        markStep(g.goalId, g.stepId, !g.done);
      }
      await toggleWeekGoal(monday, g.id, !g.done);
    } catch {
      toast(t('Не удалось сохранить план'));
    }
  };
  return (
    <div className="wp-rows">
      {list.map((g) => (
        <button key={g.id} type="button" role="checkbox" aria-checked={!!g.done} className={`wp-row${g.done ? ' done' : ''}`} onClick={() => void flip(g)}>
          <span className="wp-check" aria-hidden="true">
            {g.done && <Check size={13} weight="bold" />}
          </span>
          <span className="wp-text">{g.text}</span>
          <GoalMark id={g.goalId} />
        </button>
      ))}
    </div>
  );
}

/** Значок цели, из которой взят результат */
function GoalMark({ id }: { id?: string }) {
  const goal = useGoals((s) => (id ? s.data?.goals.find((g) => g.id === id) : undefined));
  return goal ? (
    <span className="wp-goal" role="img" aria-label={t('Шаг цели: {title}', { title: goal.title })} title={goal.title}>
      {goal.emoji || '🎯'}
    </span>
  ) : null;
}

/**
 * Карточка на «Сегодня»: план есть — три строки с отметками; плана нет — в начале недели (пн–ср) приглашение
 * его задать (можно скрыть до следующей недели). С четверга пустой план не напоминает о себе.
 * quiet — рядом уже есть другое приглашение («План на год»): своё не показываем.
 */
export function WeekPlanCard({ planner, today, quiet }: { planner: PlannerData | null; today: string; quiet?: boolean }) {
  const [edit, setEdit] = useState(false);
  const [, setHide] = useState(0);
  const monday = mondayOfYmd(today);
  const list = useWeekList(planner, monday);
  if (!planner) return null;
  const wd = (fromYmd(today).getDay() + 6) % 7;
  const sheet = edit && <WeekPlanSheet monday={monday} initial={list} onClose={() => setEdit(false)} />;
  if (!list.length) {
    if (quiet || wd > 2 || hiddenFor(monday)) return sheet || null;
    return (
      <>
        <section className="td-card wp-invite">
          <button type="button" className="wp-invite-main" onClick={() => setEdit(true)}>
            <span className="wp-invite-ic" aria-hidden="true">
              <Target size={20} weight="duotone" />
            </span>
            <span className="wp-invite-x">
              <b>{t('План недели')}</b>
              <small>{t('Три главных результата — 1 минута')}</small>
            </span>
          </button>
          <button
            type="button"
            className="icon-btn wp-invite-close"
            aria-label={t('Скрыть до следующей недели')}
            onClick={() => {
              try {
                localStorage.setItem(HIDE_KEY, monday);
              } catch {
                /* не страшно */
              }
              setHide((n) => n + 1);
            }}
          >
            <X size={16} weight="bold" />
          </button>
        </section>
        {sheet}
      </>
    );
  }
  const { done, total } = weekPlanScore(list);
  return (
    <section className="td-card wp-card">
      <div className="td-card-h">
        <span>{t('Неделя · {done} из {total}', { done, total })}</span>
        <button className="td-link" onClick={() => setEdit(true)}>
          {t('Изменить')}
        </button>
      </div>
      <WeekGoalRows monday={monday} list={list} />
      {sheet}
    </section>
  );
}

/** Блок в «Итогах недели»: план этой недели с отметками и вход в план следующей */
export function WeekPlanReview({ planner, monday }: { planner: PlannerData | null; monday: string }) {
  const [edit, setEdit] = useState<string | null>(null);
  const list = useWeekList(planner, monday);
  const nextMon = addDaysYmd(monday, 7);
  const next = weekPlanOf(planner?.days, nextMon);
  const { done, total } = weekPlanScore(list);
  return (
    <section className="wr-card wp-review" aria-label={t('План недели')}>
      <div className="wr-card-title">
        {t('План недели')}
        {total > 0 && <span className="wr-card-aside">{t('{done} из {total}', { done, total })}</span>}
      </div>
      {total > 0 ? (
        <>
          <div className="wr-hint">{t('Отметьте, что получилось')}</div>
          <WeekGoalRows monday={monday} list={list} />
        </>
      ) : (
        <div className="wr-hint">{t('Плана на эту неделю не было. Задайте три главных результата на следующую — в итогах будет видно, что получилось.')}</div>
      )}
      <button type="button" className="wp-next" onClick={() => setEdit(nextMon)}>
        <Target size={18} weight="bold" aria-hidden="true" />
        <span className="grow">{next.length ? t('План на следующую неделю: {n} из 3', { n: next.length }) : t('План на следующую неделю')}</span>
      </button>
      {edit && <WeekPlanSheet monday={edit} initial={edit === nextMon ? next : list} onClose={() => setEdit(null)} />}
    </section>
  );
}
