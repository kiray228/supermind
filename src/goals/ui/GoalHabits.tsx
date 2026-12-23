import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowSquareOut, Check, LinkSimple, Plus, X } from '@phosphor-icons/react';
import type { Habit, PlannerData } from '../../types';
import { countOn, isCounter, streakText, targetOf } from '../../habits/model';
import { bumpHabitOn, toggleHabitOn } from '../../habits/store';
import { useApp } from '../../store/appStore';
import { t } from '../../i18n/index';
import { findHabit, goalHabits, habitStat, linkableHabits } from '../habitLink';
import { linkHabit, setTargetHabit, unlinkHabit, useGoalPlanner } from '../store';
import type { Goal } from '../model';
import { Sheet } from './parts';

/** Привычки цели: отметить за сегодня прямо из цели, серия и выполнение за 30 дней */
export function HabitsSection({ goal, today }: { goal: Goal; today: string }) {
  const p = useGoalPlanner((s) => s.data);
  const [pick, setPick] = useState(false);
  const linked = goalHabits(goal, p);
  const all = linkableHabits(p);
  const free = all.filter((h) => !(goal.habitIds ?? []).includes(h.id));
  return (
    <section className="gl-sec">
      <div className="gl-sec-head">
        <h3>{t('Привычки')}</h3>
        <div className="grow" />
        {free.length > 0 && (
          <button className="btn btn-sm btn-ghost" onClick={() => setPick(true)}>
            <LinkSimple size={14} /> {t('Привязать')}
          </button>
        )}
      </div>
      {!linked.length && (
        <div className="small faint gl-sec-empty">
          {p && !all.length ? t('Заведите привычку в разделе «Привычки» — и привяжите её к цели.') : t('Привяжите привычки, которые ведут к цели: отмечайте их прямо отсюда и следите за серией.')}
        </div>
      )}
      {p && !all.length && (
        <button className="btn btn-sm btn-ghost gl-habit-go" onClick={() => useApp.getState().go('habits')}>
          <ArrowSquareOut size={14} /> {t('Открыть «Привычки»')}
        </button>
      )}
      {p && linked.length > 0 && (
        <div className="gl-steps">
          {linked.map((h) => (
            <HabitRow key={h.id} goal={goal} h={h} p={p} today={today} />
          ))}
        </div>
      )}
      {pick && <HabitPicker title={t('Привязать привычку')} habits={free} onPick={(h) => linkHabit(goal.id, h.id)} onClose={() => setPick(false)} />}
    </section>
  );
}

function HabitRow({ goal, h, p, today, fixed }: { goal: Goal; h: Habit; p: PlannerData; today: string; fixed?: boolean }) {
  const s = habitStat(p, h, today);
  const counter = isCounter(h);
  const count = countOn(p.days?.[today], h);
  const goalN = targetOf(h);
  const mark = () => void (counter ? bumpHabitOn(h, today, 1) : toggleHabitOn(h, today));
  const sub = [s.streak.n > 0 ? t('серия {n}', { n: streakText(s.streak) }) : '', t('{pct}% за 30 дней', { pct: s.rate })].filter(Boolean).join(' · ');
  return (
    <div className={'gl-item gl-habit' + (s.done ? ' is-done' : '')} style={{ '--hc': h.color } as CSSProperties}>
      <button
        className={'gl-check gl-habit-check' + (s.done ? ' on' : '')}
        onClick={mark}
        aria-label={counter ? t('+1 к «{name}» за сегодня', { name: h.name }) : s.done ? t('Снять отметку «{name}» за сегодня', { name: h.name }) : t('Отметить «{name}» за сегодня', { name: h.name })}
      >
        {s.done ? <Check size={13} weight="bold" /> : counter ? <Plus size={13} weight="bold" /> : null}
      </button>
      <span className="gl-habit-ic" aria-hidden>
        {h.icon ?? '🔥'}
      </span>
      <span className="grow gl-habit-main">
        <span className="ellipsis gl-habit-name">{h.name}</span>
        <span className="tiny faint ellipsis">{sub}</span>
      </span>
      {counter && (
        <span className="gl-subs tiny">
          {count}/{goalN}
        </span>
      )}
      {!fixed && (
        <button className="icon-btn gl-mini-btn" onClick={() => unlinkHabit(goal.id, h.id)} aria-label={t('Отвязать привычку')} title={t('Отвязать от цели')}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}

/** Обзор недели: привычки цели (и та, по которой считается число) — отметить за сегодня, без настроек */
export function ReviewHabits({ goal, today }: { goal: Goal; today: string }) {
  const p = useGoalPlanner((s) => s.data);
  if (!p) return null;
  const ids = [...new Set([...(goal.target?.habitId ? [goal.target.habitId] : []), ...(goal.habitIds ?? [])])];
  const list = goalHabits({ habitIds: ids }, p);
  if (!list.length) return null;
  return (
    <div className="gl-steps">
      {list.map((h) => (
        <HabitRow key={h.id} goal={goal} h={h} p={p} today={today} fixed />
      ))}
    </div>
  );
}

/** Выбор привычки (для привязки к цели или для счёта числовой цели) */
export function HabitPicker({ title, habits, onPick, onClose }: { title: string; habits: Habit[]; onPick: (h: Habit) => void; onClose: () => void }) {
  return (
    <Sheet onClose={onClose} title={title} className="gl-picker" width={460}>
      <div className="gl-pick-list">
        {habits.length === 0 && <div className="empty small">{t('Нет подходящих привычек')}</div>}
        {habits.map((h) => (
          <button
            key={h.id}
            className="gl-pick-item"
            onClick={() => {
              onPick(h);
              onClose();
            }}
          >
            <span aria-hidden>{h.icon ?? '🔥'}</span>
            <span className="grow ellipsis">{h.name}</span>
            {isCounter(h) && <span className="tiny faint">×{targetOf(h)}</span>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Числовая цель считается по привычке: выбор привычки и строка «считается по …» (fixed — только строка) */
export function TargetHabit({ goal, fixed }: { goal: Goal; fixed?: boolean }) {
  const p = useGoalPlanner((s) => s.data);
  const [pick, setPick] = useState(false);
  const tg = goal.target;
  if (!tg || !p) return null;
  const h = findHabit(p, tg.habitId);
  const all = linkableHabits(p);
  if (!h && (fixed || !all.length)) return null;
  return (
    <div className="gl-target-habit small">
      {h ? (
        <>
          <span className="grow">
            {t('Считается само по привычке «{name}»', { name: `${h.icon ?? ''} ${h.name}`.trim() })}
            <span className="faint">{' · '}{isCounter(h) ? t('сколько раз отмечено') : t('дни с отметкой')}</span>
          </span>
          {!fixed && (
            <button className="btn btn-sm btn-ghost" onClick={() => setTargetHabit(goal.id, undefined)}>
              {t('Считать вручную')}
            </button>
          )}
        </>
      ) : (
        <button className="btn btn-sm btn-ghost" onClick={() => setPick(true)}>
          <LinkSimple size={14} /> {t('Считать по привычке')}
        </button>
      )}
      {pick && <HabitPicker title={t('Считать по привычке')} habits={all} onPick={(x) => setTargetHabit(goal.id, x.id)} onClose={() => setPick(false)} />}
    </div>
  );
}
