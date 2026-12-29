import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { ArrowRight, CaretRight } from '../../ui/dirIcons';
import { dayLabel } from '../../tasks/model';
import { dayGain, deadlineInfo, goalPace, goalProgress, goalProgressInfo, isUnplanned, nextMove, nextStep, paceShort, periodLabel, stalledDays, type Goal, type LifeArea, type TaskLookup } from '../model';
import { doMove, getGoal, openGoal, setGoalStatus } from '../store';
import { GoalDeleteAsk } from './GoalDeleteAsk';
import { savingsInfo } from '../savings';
import { areaColor, ProgressBar, ProgressRing } from './parts';
import { DepositPortal, SavingsCardRow } from './Savings';
import { isCheck, MoveCheck, MovePill, NextStepAsk, type CheckMove } from './Move';
import { useFinance } from '../../finance/store';
import { ActionSheet } from '../../finance/ui/common';
import { mergeHandlers, useLongPress, useSwipeActions } from '../../ui/gestures';
import { SwipeBg } from '../../ui/SwipeBg';
import { Check } from '@phosphor-icons/react';
import { makeTaskLookup } from '../model';
import { useTasks } from '../../tasks/store';
import { nw, t } from '../../i18n/index';

/** Точка держится за слово перед ней: новая строка с точки не начинается */
const SEP = '\u00a0· ';

/** Строка цели в сгруппированном списке: кольцо прогресса с эмодзи, название, сфера и срок, полоса прогресса.
 *  Ближайший шаг отмечается прямо здесь, число — кнопкой «+1»: заходить в цель не нужно.
 *  Свайп влево — удалить (после вопроса с деревом последствий), долгое нажатие — меню: пополнить, отложить, в архив, удалить */
export function GoalCard({ goal, area, look, today, hidePeriod }: { goal: Goal; area?: LifeArea; look: TaskLookup; today: string; hidePeriod?: boolean }) {
  const savings = goal.mode === 'savings';
  // копилка считается по остатку счёта — перерисовываемся при изменении финансов
  const fin = useFinance((s) => (savings ? s.data : null));
  const [menu, setMenu] = useState(false);
  const [deposit, setDeposit] = useState(false);
  const [ask, setAsk] = useState(false);
  const press = useLongPress(() => setMenu(true));
  // строка вернётся на место сама, если в вопросе ответили «Оставить»
  const swipe = useSwipeActions({ onDelete: () => setAsk(true) });
  const pct = goalProgress(goal, look);
  const dl = deadlineInfo(goal, today);
  // темп: «в графике / отстаёт / опережает» и отметка на полосе, где цель должна быть к сегодня
  const pace = goalPace(goal, goalProgressInfo(goal, look), today);
  const paced = pace.state === 'on' || pace.state === 'ahead' || pace.state === 'behind';
  // две недели и дольше без движения — метка вместо темпа (она важнее)
  const stalled = stalledDays(goal, look, today);
  const color = areaColor(area);
  const loose = isUnplanned(goal) && goal.status === 'active';
  const made = loose ? goalProgressInfo(goal, look).done : 0;
  const sv = savings ? savingsInfo(goal, fin) : null;
  const canDeposit = !!sv && !sv.loading && !sv.missing && !sv.reached && goal.status === 'active';
  const st = goal.status;
  const items = [
    ...(canDeposit ? [{ label: t('Пополнить'), run: () => setDeposit(true) }] : []),
    ...(st === 'active' ? [{ label: t('Отложить'), run: () => setGoalStatus(goal.id, 'paused') }] : []),
    ...(st === 'paused' || st === 'archived' ? [{ label: st === 'paused' ? t('Возобновить') : t('Вернуть из архива'), run: () => setGoalStatus(goal.id, 'active') }] : []),
    ...(st !== 'archived' ? [{ label: t('В архив'), run: () => setGoalStatus(goal.id, 'archived') }] : []),
    { label: t('Удалить'), danger: true, run: () => setAsk(true) },
  ];
  return (
    <>
      <div ref={swipe.wrap} className={'gl-card-sw ' + swipe.wrapClass}>
        <SwipeBg dx={swipe.dx} armed={swipe.armed} onDelete={swipe.confirmDelete} />
        {/* не button: внутри строки есть свои кнопки — отметка шага, «+1», «Пополнить» */}
        <div
          className={'gl-card sw-row' + (savings ? ' is-sv' : '') + (goal.status !== 'active' ? ' is-' + goal.status : '')}
          style={{ '--c': color, ...swipe.style } as CSSProperties}
          onClick={() => openGoal(goal.id)}
          {...mergeHandlers(press, swipe.bind)}
          role="button"
          tabIndex={0}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            openGoal(goal.id);
          }}
        >
          <ProgressRing pct={pct} size={46} stroke={4} color={color}>
            <span className="gl-card-emoji">{goal.emoji || '🎯'}</span>
          </ProgressRing>
          <span className="gl-card-main">
            <span className="gl-card-title">
              {goal.priority > 0 && <span className={'gl-prio p' + goal.priority} aria-hidden />}
              <span className="gl-card-name">{goal.title || t('Без названия')}</span>
            </span>
            {/* обычный текст: не хватает места — переносится целиком, а не режется (№35) */}
            <span className="gl-card-meta">
              {area && <span className="gl-card-area">{area.name}</span>}
              {!hidePeriod && (
                <>
                  {area && <span className="gl-card-sep">{SEP}</span>}
                  <span>{periodLabel(goal)}</span>
                </>
              )}
              {(area || !hidePeriod) && <span className="gl-card-sep">{SEP}</span>}
              {/* у отложенной и архивной цели срок не «горит» */}
              <span className={'gl-due is-' + (goal.status === 'paused' ? 'paused' : goal.status === 'archived' ? 'none' : dl.state)}>
                {goal.status === 'paused' ? t('отложена') : goal.status === 'archived' ? t('в архиве') : dl.text}
              </span>{' '}
              {/* метка-«таблетка»: не хватает места (телефон) — уходит на вторую строку, срок не обрезается */}
              {stalled !== null ? (
                <span className="gl-pace-tag is-stalled">{t('без движения {days}', { days: nw(stalled, 'день', 'дня', 'дней') })}</span>
              ) : (
                paced && <span className={'gl-pace-tag is-' + pace.state}>{paceShort(pace)}</span>
              )}
            </span>
            {savings && <SavingsCardRow goal={goal} />}
            {!savings && <CardMove goal={goal} area={area} look={look} today={today} />}
            <span className="gl-card-foot">
              <ProgressBar pct={pct} color={color} mark={paced ? pace.expected : undefined} />
              {/* план ещё не составлен — вместо процента честный счёт сделанного */}
              {loose ? made > 0 && <span className="gl-card-left">{t('сделано: {steps}', { steps: nw(made, 'шаг', 'шага', 'шагов') })}</span> : <span className="gl-card-pct">{pct}%</span>}
              {!loose && pct < 100 && goal.status === 'active' && <span className="gl-card-left">{t('осталось {n}%', { n: 100 - pct })}</span>}
            </span>
          </span>
          <CaretRight className="gl-card-chev" size={15} weight="bold" />
        </div>
      </div>
      {menu && <ActionSheet title={`${goal.emoji || '🎯'} ${goal.title || t('Без названия')}`} items={items} onClose={() => setMenu(false)} />}
      {deposit && <DepositPortal goal={goal} onClose={() => setDeposit(false)} />}
      {ask && <GoalDeleteAsk goal={goal} onClose={() => setAsk(false)} />}
    </>
  );
}

/** Задачи сразу после отметки: у строки ещё прежний поиск */
const freshLook = () => makeTaskLookup(useTasks.getState().data?.tasks);

/** Отметили — секунду видно, что именно и сколько это дало, потом встаёт следующий шаг */
const FLASH_MS = 1500;

/** Ближайшее действие цели в строке списка */
function CardMove({ goal, area, look, today }: { goal: Goal; area?: LifeArea; look: TaskLookup; today: string }) {
  const [flash, setFlash] = useState<{ title: string; gain: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const move = goal.status === 'active' ? nextMove(goal, look) : null;

  if (!move) {
    // отложенная и архивная — только словами, что было дальше
    const next = nextStep(goal, look);
    return next ? (
      <span className="gl-card-next">
        <ArrowRight size={13} weight="bold" />
        <span className="ellipsis">{next}</span>
      </span>
    ) : null;
  }
  if (flash)
    return (
      <span className="gl-card-next gl-mv is-flash" role="status">
        <span className="gl-check on" aria-hidden="true">
          <Check size={13} weight="bold" />
        </span>
        <span className="ellipsis">{flash.title}</span>
        {flash.gain > 0 && <b className="gl-mv-gain">+{flash.gain}%</b>}
      </span>
    );
  if (isCheck(move)) {
    const tick = (m: CheckMove) => {
      const before = dayGain(goal, look, today);
      doMove(goal.id, m);
      const g = getGoal(goal.id);
      const after = g ? dayGain(g, freshLook(), today) : before;
      setFlash({ title: m.title, gain: Math.round(after - before) });
      timer.current = setTimeout(() => setFlash(null), FLASH_MS);
    };
    const task = move.kind === 'task' ? look(move.id) : move.kind === 'step' && move.taskId ? look(move.taskId) : undefined;
    return (
      <span className="gl-card-next gl-mv">
        <MoveCheck title={move.title} on={false} onClick={() => tick(move)} />
        <span className="ellipsis">{move.title}</span>
        {task?.date && <span className="gl-mv-date">{dayLabel(task.date)}</span>}
      </span>
    );
  }
  if (move.kind === 'first') return <NextStepAsk goal={goal} area={area} any={move.any} />;
  return (
    <span className="gl-card-next gl-mv">
      <span className="ellipsis grow">{move.kind === 'number' || move.kind === 'habit' ? move.left : move.kind === 'finish' ? t('Всё сделано!') : t('Отметьте, насколько продвинулись')}</span>
      {move.kind === 'habit' ? <span className="gl-mv-date">{t('по привычке')}</span> : <MovePill goal={goal} move={move} />}
    </span>
  );
}
