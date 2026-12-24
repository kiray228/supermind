/**
 * Цели в плане дня на «Сегодня»: по одной строке — ближайший шаг, отметка одним касанием, «Скрыть до завтра».
 * Что показывать и в каком порядке — goals/today.ts. Целей нет — блок не занимает места.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowSquareOut, CalendarPlus, DotsThree, EyeSlash } from '@phosphor-icons/react';
import { toast, useApp } from '../../store/appStore';
import { useTasks } from '../../tasks/store';
import { useFinance } from '../../finance/store';
import { datelessActive } from '../../views/today/model';
import { isActive } from '../../tasks/model';
import type { WeekGoal } from '../../types';
import { Menu, MenuItem } from '../../ui/menu/Menu';
import { t } from '../../i18n/index';
import { fmtNum, isUnplanned, targetNow, type Goal, type GoalsData, type LifeArea, type TaskLookup } from '../model';
import { createGoalTask, ensureGoalPlanner, ensureGoals, markStep, openGoal, skipGoal, skippedGoals, useGoals } from '../store';
import { savingsInfo, savingsLine } from '../savings';
import { todayGoals, type TodayRow } from '../today';
import { areaColor, areaOf, useTaskLookup } from './parts';
import { doMove } from '../store';
import { isCheck, MoveCheck, MovePill, NextStepAsk } from './Move';
import { DepositPortal } from './Savings';
import '../../views/goals.css';

/** Открыть карточку цели из другого раздела. Раздел «Цели» при входе и выходе сбрасывает открытую цель — сначала он */
function goGoal(id: string) {
  useApp.getState().go('goals');
  let n = 0;
  const wait = () => {
    if (document.querySelector('.gl-page')) openGoal(id);
    else if (n++ < 60) setTimeout(wait, 50);
  };
  wait();
}

export function TodayGoals({ today, week }: { today: string; week?: readonly WeekGoal[] }) {
  const data = useGoals((s) => s.data);
  const loaded = useTasks((s) => !!s.data);
  useEffect(() => {
    void ensureGoals().catch(() => undefined);
    ensureGoalPlanner();
  }, []);
  // пока задачи не загружены, не ясно, что уже в плане дня, — не мигаем лишней строкой
  return data && loaded && data.goals.some((g) => g.status === 'active') ? <Rows data={data} today={today} week={week} /> : null;
}

function Rows({ data, today, week }: { data: GoalsData; today: string; week?: readonly WeekGoal[] }) {
  const look = useTaskLookup();
  const tasks = useTasks((s) => s.data?.tasks);
  // копилки считаются по остатку счёта
  useFinance((s) => (data.goals.some((g) => g.mode === 'savings') ? s.data : null));
  const [skipped, setSkipped] = useState(() => skippedGoals(today));
  const [all, setAll] = useState(false);
  const shown = useMemo(() => new Set(datelessActive((tasks ?? []).filter(isActive)).slice(0, 3).map((x) => x.id)), [tasks]);
  const { rows, more } = todayGoals(data, look, today, { shown, week, skipped });
  if (!rows.length && !more.length) return null;
  const hide = (g: Goal, on: boolean) => {
    skipGoal(g.id, on, today);
    setSkipped(skippedGoals(today));
    if (on) toast(t('Скрыто до завтра: {title}', { title: g.title }), { label: t('Вернуть'), run: () => hide(g, false) });
  };
  const row = (r: TodayRow) => <GoalRow key={r.goal.id} r={r} area={areaOf(data, r.goal.areaId)} look={look} today={today} onHide={() => hide(r.goal, true)} />;
  return (
    <div className="td-group td-goals" data-lm="">
      <div className="td-late-h">
        <span className="td-sub">{t('Шаги к целям')}</span>
        <button className="td-link" onClick={() => useApp.getState().go('goals')} aria-label={t('Открыть «Цели»')}>
          {t('Все цели')}
        </button>
      </div>
      {rows.map(row)}
      {all && more.map(row)}
      {!all && more.length > 0 && (
        <button className="td-more td-more-nd" onClick={() => setAll(true)}>
          {t('Ещё целей: {n}', { n: more.length })}
        </button>
      )}
    </div>
  );
}

function GoalRow({ r, area, look, today, onHide }: { r: TodayRow; area?: LifeArea; look: TaskLookup; today: string; onHide: () => void }) {
  const { goal: g, move, done } = r;
  const [menu, setMenu] = useState(false);
  const [deposit, setDeposit] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const name = g.title || t('Без названия');
  // шаг сделан сегодня — остаётся отмеченным до завтра
  const ticked = done && 'id' in done ? done : undefined;
  const gain = r.gain > 0 && !isUnplanned(g) ? `+${r.gain}%` : '';
  const check = isCheck(move) ? move : null;
  const canTask = !ticked && move?.kind === 'step' && !(move.taskId && look(move.taskId));

  let title = name;
  let sub = '';
  if (ticked) {
    title = ticked.title;
    sub = [name, gain].filter(Boolean).join(' · ');
  } else if (check) {
    title = check.title;
    sub = name;
  } else if (move?.kind === 'first') sub = name;
  else if (move?.kind === 'finish') sub = t('Всё сделано — завершить цель?');
  else if (move?.kind === 'savings') sub = savingsLine(savingsInfo(g));
  else if (move?.kind === 'percent') sub = [`${Math.round(g.manual)}%`, done ? t('сегодня {gain}', { gain }) : ''].filter(Boolean).join(' · ');
  else if (move?.kind === 'number') {
    const tg = targetNow(g)!;
    const sum = done?.kind === 'number' ? `${done.sum > 0 ? '+' : '−'}${fmtNum(Math.abs(done.sum))}` : '';
    sub = [`${fmtNum(tg.current)} / ${fmtNum(tg.target)}${tg.unit ? ' ' + tg.unit : ''}`, sum ? t('сегодня {gain}', { gain: sum }) : ''].filter(Boolean).join(' · ');
  }

  return (
    <>
      <div className={'td-row td-goal' + (ticked ? ' is-done' : '')} data-lm="" onClick={() => goGoal(g.id)}>
        <span className="td-t td-goal-e" aria-hidden="true">
          {g.emoji || '🎯'}
        </span>
        <span className="td-bar" style={{ background: areaColor(area) }} aria-hidden="true" />
        {!ticked && move?.kind === 'first' ? (
          <span className="td-goal-ask">
            <NextStepAsk goal={g} area={area} any={move.any} />
            <small className="ellipsis">{sub}</small>
          </span>
        ) : (
          <button type="button" className="td-ttl">
            <span className="ellipsis">{title}</span>
            {sub && <small className="ellipsis">{sub}</small>}
          </button>
        )}
        <button
          ref={more}
          type="button"
          className="td-goal-more"
          aria-label={t('Действия: {title}', { title: name })}
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={(e) => {
            e.stopPropagation();
            setMenu(true);
          }}
        >
          <DotsThree size={18} weight="bold" />
        </button>
        {ticked ? (
          <MoveCheck title={ticked.title} on onClick={() => markStep(g.id, ticked.id, false)} />
        ) : check ? (
          <MoveCheck title={check.title} on={false} onClick={() => doMove(g.id, check)} />
        ) : move && !isCheck(move) && move.kind !== 'first' && move.kind !== 'habit' ? (
          <MovePill goal={g} move={move} onDeposit={() => setDeposit(true)} />
        ) : null}
      </div>
      {/* окна — вне строки: касания в них не должны открывать цель */}
      {menu && (
        <Menu anchor={more} align="end" label={t('Действия: {title}', { title: name })} title={name} onClose={() => setMenu(false)}>
          <MenuItem icon={<ArrowSquareOut />} onClick={() => goGoal(g.id)}>
            {t('Открыть цель')}
          </MenuItem>
          {canTask && move?.kind === 'step' && (
            <MenuItem icon={<CalendarPlus />} onClick={() => void createGoalTask(g.id, move.title, { stageId: move.stageId, stepId: move.id, date: today })}>
              {t('Сделать задачей на сегодня')}
            </MenuItem>
          )}
          <MenuItem icon={<EyeSlash />} onClick={onHide}>
            {t('Скрыть до завтра')}
          </MenuItem>
        </Menu>
      )}
      {deposit && <DepositPortal goal={g} onClose={() => setDeposit(false)} />}
    </>
  );
}
