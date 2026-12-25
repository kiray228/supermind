import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Archive, ArrowCounterClockwise, DotsThree, Gift, LinkSimple, MagnifyingGlass, Minus, Pause, PencilSimple, Plus, Quotes, Trash } from '@phosphor-icons/react';
import { dayLabel, isActive } from '../../tasks/model';
import { useTasks } from '../../tasks/store';
import { todayYmd } from '../../utils/mapTasks';
import {
  deadlineInfo,
  fmtNum,
  fullDate,
  GOAL_PRIORITIES,
  goalProgress,
  goalProgressInfo,
  isUnplanned,
  linkedTaskIds,
  MODES,
  moodEmoji,
  periodLabel,
  STATUS_LABEL,
  timeElapsed,
  goalPace,
  needText,
  paceLabel,
  progressSeries,
  recentRate,
  stalledDays,
  targetNow,
  type Goal,
  type PaceInfo,
  type GoalsData,
} from '../model';
import { bumpTarget, createGoalTask, linkTask, setGoalStatus, setManualProgress, updateGoal, useGoalPlanner } from '../store';
import { GoalDeleteAsk } from './GoalDeleteAsk';
import { Menu, MenuItem, MenuSep } from '../../ui/menu/Menu';
import { Chip } from '../../ui/kit/Chip';
import { Slider } from '../../ui/kit/Slider';
import { Button } from '../../ui/kit/Button';
import { areaColor, areaOf, ProgressBar, ProgressRing, Sheet, useTaskLookup } from './parts';
import { AddInput } from './AddInput';
import { StagesSection, TaskMini } from './Stages';
import { SavingsBlock } from './Savings';
import { ProgressChart } from './Chart';
import { HabitsSection, TargetHabit } from './GoalHabits';
import { useFinance } from '../../finance/store';
import { nw, t } from '../../i18n/index';
import { fmtDateTime } from '../../i18n/dates';

const dtFmt = (ms: number) =>
  fmtDateTime(new Date(ms), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function GoalDetail({ data, goal, onClose, onEdit }: { data: GoalsData; goal: Goal; onClose: () => void; onEdit: () => void }) {
  const look = useTaskLookup();
  // копилка: прогресс зависит от остатка счёта — перерисовываемся при изменении финансов
  const fin = useFinance((s) => (goal.mode === 'savings' ? s.data : null));
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState(false);
  const [ask, setAsk] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const today = todayYmd();
  const area = areaOf(data, goal.areaId);
  const color = areaColor(area);
  const pct = goalProgress(goal, look);
  const info = goalProgressInfo(goal, look);
  // плана ещё нет: процент был бы выдумкой — показываем, сколько сделано
  const loose = isUnplanned(goal) && goal.status === 'active';
  const dl = deadlineInfo(goal, today);
  const elapsed = goal.status === 'active' ? timeElapsed(goal, today) : null;
  // график по дням: из дат шагов, подзадач, задач, истории числа и движений копилки
  const series = useMemo(() => progressSeries(goal, look, today), [goal, look, today, fin]); // eslint-disable-line react-hooks/exhaustive-deps
  const pace = goalPace(goal, info, today, recentRate(series, today));
  const paced = pace.state === 'on' || pace.state === 'ahead' || pace.state === 'behind';
  const prio = GOAL_PRIORITIES.find((p) => p.v === goal.priority);

  // главное действие внизу зависит от состояния цели; остальное — в «⋯»
  const st = goal.status;
  const main =
    st === 'active'
      ? { label: t('Цель достигнута'), onClick: () => setGoalStatus(goal.id, 'done') }
      : st === 'paused'
        ? { label: t('Возобновить'), onClick: () => setGoalStatus(goal.id, 'active') }
        : { label: t('Вернуть в работу'), onClick: () => setGoalStatus(goal.id, 'active') };

  const head = (
    <div className="gl-detail-head grow">
      <ProgressRing pct={pct} size={60} stroke={5} color={color}>
        <span className="gl-detail-emoji">{goal.emoji || '🎯'}</span>
      </ProgressRing>
      <div className="grow">
        <h2 className="gl-detail-title">{goal.title}</h2>
        <div className="gl-detail-meta tiny">
          {area && (
            <span className="gl-pill" style={{ '--c': area.color } as CSSProperties}>
              {area.emoji} {area.name}
            </span>
          )}
          <span className="faint">{periodLabel(goal)}</span>
          {goal.priority > 0 && prio && (
            <span className="gl-prio-label">
              <span className={'gl-prio p' + goal.priority} aria-hidden /> {prio.label}
            </span>
          )}
          {goal.status !== 'active' && <span className={'gl-status is-' + goal.status}>{STATUS_LABEL[goal.status]}</span>}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <Sheet
        onClose={onClose}
        className="gl-detail"
        head={head}
        label={goal.title}
        size="tall"
        width={600}
        trail={
          <button ref={more} type="button" className="icon-btn gl-more" aria-label={t('Ещё')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(true)}>
            <DotsThree size={22} weight="bold" />
          </button>
        }
        secondary={{ label: t('Изменить'), onClick: onEdit }}
        primary={main}
      >
        {goal.why && (
          <div className="gl-why" style={{ '--c': color } as CSSProperties}>
            <Quotes size={16} />
            <div>
              <div className="tiny faint">{t('Зачем мне это')}</div>
              <div className="gl-why-text">{goal.why}</div>
            </div>
          </div>
        )}
        {goal.reward && (
          <div className="gl-why gl-reward" style={{ '--c': color } as CSSProperties}>
            <Gift size={16} />
            <div>
              <div className="tiny faint">{t('Чем себя награжу')}</div>
              <div className="gl-why-text">{goal.reward}</div>
            </div>
          </div>
        )}

        <section className="gl-sec gl-progress" style={{ '--c': color } as CSSProperties}>
          <div className="gl-progress-top">
            {loose ? <b className="gl-loose">{info.done ? t('сделано: {steps}', { steps: nw(info.done, 'шаг', 'шага', 'шагов') }) : t('Начало пути')}</b> : <span className="gl-big-pct">{pct}%</span>}
            {!loose && pct < 100 && goal.status !== 'done' && <span className="gl-left">{t('осталось {n}%', { n: 100 - pct })}</span>}
            <span className={'gl-due is-' + dl.state}>{dl.text}</span>
          </div>
          <ProgressBar pct={pct} color={color} mark={paced ? pace.expected : undefined} />
          {elapsed !== null && (
            <div className="tiny faint gl-elapsed">
              {t('Прошло {pct}% срока', { pct: elapsed })}
              {goal.deadline ? ' · ' + t('до {date}', { date: fullDate(goal.deadline) }) : ''}
            </div>
          )}
          <PaceBlock goal={goal} pace={pace} pct={pct} stalled={stalledDays(goal, look, today)} />
          {!loose && <ProgressChart goal={goal} series={series} color={color} today={today} />}
          {goal.mode !== 'savings' && (
            // чипы, а не сегменты: четыре слова («Тапсырмалар», «Вручную») в равные доли на узком экране не помещаются
            <div className="hgf-chips gl-mode-chips" role="group" aria-label={t('Как считать прогресс')}>
              {MODES.filter((m) => m.v !== 'savings').map((m) => (
                <Chip key={m.v} selected={goal.mode === m.v} onClick={() => goal.mode !== m.v && updateGoal(goal.id, { mode: m.v })}>
                  {m.label}
                </Chip>
              ))}
            </div>
          )}
          {goal.mode === 'savings' && <SavingsBlock goal={goal} onEdit={onEdit} />}
          {goal.mode === 'manual' && <ManualSlider goal={goal} />}
          {goal.mode === 'target' && <TargetBlock goal={goal} />}
          {goal.mode === 'stages' && (
            <div className="small muted">{loose && info.total ? t('Когда шагов станет три и больше, появится процент') : info.total ? t('Выполнено {done} из {total} шагов', { done: info.done, total: info.total }) : t('Добавьте этапы и шаги ниже — прогресс посчитается сам')}</div>
          )}
          {goal.mode === 'tasks' && (
            <div className="small muted">{info.total ? t('Выполнено {done} из {total} задач', { done: info.done, total: info.total }) : t('Создайте или привяжите задачи — прогресс посчитается по ним')}</div>
          )}
        </section>

        <StagesSection goal={goal} area={area} look={look} />

        <section className="gl-sec">
          <div className="gl-sec-head">
            <h3>{t('Задачи')}</h3>
            <div className="grow" />
            <button className="btn btn-sm btn-ghost" onClick={() => setPicker(true)}>
              <LinkSimple size={14} /> {t('Привязать')}
            </button>
          </div>
          {goal.taskIds.length === 0 && <div className="small faint gl-sec-empty">{t('Задачи появятся в разделе «Задачи» с тегом #цель.')}</div>}
          <div className="gl-steps">
            {goal.taskIds.map((id) => (
              <TaskMini key={id} goalId={goal.id} taskId={id} look={look} />
            ))}
            <AddInput placeholder={t('Новая задача к цели')} onAdd={(t) => void createGoalTask(goal.id, t)} />
          </div>
        </section>

        <HabitsSection goal={goal} today={today} />

        <section className="gl-sec">
          <div className="gl-sec-head">
            <h3>{t('Заметки')}</h3>
          </div>
          <NotesField goal={goal} />
        </section>

        <HistorySection goal={goal} />

      </Sheet>
      {menu && (
        <Menu anchor={more} align="end" label={t('Ещё')} title={goal.title} onClose={() => setMenu(false)}>
          <MenuItem icon={<PencilSimple />} onClick={onEdit}>
            {t('Изменить')}
          </MenuItem>
          {st === 'active' && (
            <MenuItem icon={<Pause />} onClick={() => setGoalStatus(goal.id, 'paused')}>
              {t('Отложить')}
            </MenuItem>
          )}
          {(st === 'done' || st === 'archived') && (
            <MenuItem icon={<ArrowCounterClockwise />} onClick={() => setGoalStatus(goal.id, 'active')}>
              {t('Вернуть в работу')}
            </MenuItem>
          )}
          {st !== 'archived' && (
            <MenuItem icon={<Archive />} onClick={() => setGoalStatus(goal.id, 'archived')}>
              {t('В архив')}
            </MenuItem>
          )}
          <MenuSep />
          <MenuItem icon={<Trash />} danger onClick={() => setAsk(true)}>
            {t('Удалить цель')}
          </MenuItem>
        </Menu>
      )}
      {ask && <GoalDeleteAsk goal={goal} onClose={() => setAsk(false)} />}
      {picker && <TaskPicker goal={goal} onClose={() => setPicker(false)} />}
    </>
  );
}

/** Темп: в графике ли цель, когда дойдём при нынешнем темпе и сколько делать, чтобы успеть */
export function PaceBlock({ goal, pace, pct, stalled }: { goal: Goal; pace: PaceInfo; pct: number; stalled?: number | null }) {
  if (goal.status !== 'active' || pct >= 100) return null;
  const label = paceLabel(pace);
  const late = !!(pace.forecast && goal.deadline && pace.forecast > goal.deadline);
  const lines: { text: string; warn?: boolean }[] = [];
  if (pace.forecast)
    lines.push(
      !late
        ? { text: t('В таком темпе — к {date}', { date: fullDate(pace.forecast) }) }
        : pace.state === 'behind' || pace.state === 'late'
          ? { text: t('В таком темпе — только к {date}, позже срока', { date: fullDate(pace.forecast) }), warn: true }
          : // в графике, но последние недели медленнее: предупреждаем мягко
            { text: t('Темп последних недель — к {date}, чуть позже срока', { date: fullDate(pace.forecast) }), warn: true },
    );
  else if (pct === 0) lines.push({ text: t('Пока нет движения — начните с первого шага') });
  if (stalled && pct > 0) lines.push({ text: t('Без движения {days} — сделайте маленький шаг', { days: nw(stalled, 'день', 'дня', 'дней') }), warn: true });
  if (pace.need) lines.push({ text: t('Чтобы успеть: {what}', { what: needText(pace.need) }) });
  if (!label && !lines.length) return null;
  return (
    <div className="gl-pace">
      {label && <span className={'gl-pace-pill is-' + pace.state}>{label}</span>}
      {lines.map((l, i) => (
        <div key={i} className={'small gl-pace-line' + (l.warn ? ' is-warn' : '')}>
          {l.text}
        </div>
      ))}
    </div>
  );
}

export function ManualSlider({ goal }: { goal: Goal }) {
  const [v, setV] = useState(goal.manual);
  useEffect(() => setV(goal.manual), [goal.manual]);
  return (
    <div className="gl-manual">
      <div className="grow">
        <Slider
          label={t('Процент выполнения')}
          value={v}
          min={0}
          max={100}
          step={5}
          ticks={21}
          format={(x) => `${x}%`}
          onChange={(x) => {
            setV(x);
            setManualProgress(goal.id, x);
          }}
        />
      </div>
      <span className="gl-manual-val">{v}%</span>
    </div>
  );
}

/** Числовая цель: «−» и «+», своё значение и последние изменения (compact — без них, для обзора недели) */
export function TargetBlock({ goal, compact }: { goal: Goal; compact?: boolean }) {
  const [amount, setAmount] = useState('');
  // значение «по привычке» считается само (подписка — чтобы пересчитать при новой отметке)
  useGoalPlanner((s) => (goal.target?.habitId ? s.data : null));
  const tg = targetNow(goal);
  if (!tg) return null;
  const auto = !!tg.habitId;
  const unit = tg.unit ? ' ' + tg.unit : '';
  const add = (sign: 1 | -1) => {
    const n = Number(amount.replace(/\s/g, '').replace(',', '.'));
    if (!amount.trim() || !Number.isFinite(n) || n === 0) return;
    bumpTarget(goal.id, sign * Math.abs(n));
    setAmount('');
  };
  const recent = goal.history.filter((h) => h.kind === 'target').slice(-5).reverse();
  return (
    <div className="gl-target">
      <div className="gl-target-row">
        {!auto && (
          <button className="gl-round-btn" onClick={() => bumpTarget(goal.id, -tg.step)} aria-label={t('Убавить {n}', { n: fmtNum(tg.step) })}>
            <Minus size={20} />
          </button>
        )}
        <div className="gl-target-val">
          <b>{fmtNum(tg.current)}</b>
          <span className="muted">
            {' '}
            / {fmtNum(tg.target)}
            {unit}
          </span>
          {tg.start !== 0 && <div className="tiny faint">{t('начало: {n}', { n: fmtNum(tg.start) })}</div>}
        </div>
        {!auto && (
          <button className="gl-round-btn is-plus" onClick={() => bumpTarget(goal.id, tg.step)} aria-label={t('Прибавить {n}', { n: fmtNum(tg.step) })}>
            <Plus size={20} />
          </button>
        )}
      </div>
      <TargetHabit goal={goal} fixed={compact} />
      {!auto && (
        <div className="gl-target-add">
          <input className="input" inputMode="decimal" placeholder={t('Своё значение')} value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(1)} />
          <Button kind="secondary" onClick={() => add(-1)} disabled={!amount.trim()} label={t('Убавить')}>
            −
          </Button>
          <Button onClick={() => add(1)} disabled={!amount.trim()} label={t('Прибавить')}>
            +
          </Button>
        </div>
      )}
      {!compact && recent.length > 0 && (
        <div className="gl-incs">
          {recent.map((h) => (
            <div key={h.id} className="tiny row">
              <span className={'gl-inc ' + ((h.delta ?? 0) >= 0 ? 'is-up' : 'is-down')}>{h.text}</span>
              <span className="grow" />
              <span className="faint">{dtFmt(h.at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Заметки: сохраняются с задержкой и при закрытии окна */
function NotesField({ goal }: { goal: Goal }) {
  const [v, setV] = useState(goal.notes);
  const latest = useRef({ v, saved: goal.notes, id: goal.id });
  latest.current.v = v;
  useEffect(() => {
    if (v === latest.current.saved) return;
    const t = setTimeout(() => {
      latest.current.saved = v;
      updateGoal(goal.id, { notes: v });
    }, 600);
    return () => clearTimeout(t);
  }, [v, goal.id]);
  useEffect(
    () => () => {
      const l = latest.current;
      if (l.v !== l.saved) updateGoal(l.id, { notes: l.v });
    },
    [],
  );
  return <textarea className="textarea gl-notes" value={v} placeholder={t('Мысли, ресурсы, ссылки, выводы…')} onChange={(e) => setV(e.target.value)} rows={3} />;
}

function HistorySection({ goal }: { goal: Goal }) {
  const [all, setAll] = useState(false);
  const items = [...goal.history].reverse();
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 6);
  return (
    <section className="gl-sec">
      <div className="gl-sec-head">
        <h3>{t('История')}</h3>
        <span className="tiny faint">{items.length}</span>
      </div>
      <div className="gl-history">
        {shown.map((h) => (
          <div key={h.id} className="gl-hist">
            <span className={'gl-hist-dot is-' + (h.kind ?? 'info') + (h.mood ? ' m-' + h.mood : '')} />
            {/* у отметки обзора цвет — у точки; значок в тексте — для старых версий */}
            <span className="grow small">{h.mood && h.text.startsWith(moodEmoji(h.mood)) ? h.text.slice(moodEmoji(h.mood).length).trim() : h.text}</span>
            <span className="tiny faint">{dtFmt(h.at)}</span>
          </div>
        ))}
      </div>
      {items.length > 6 && (
        <button className="btn btn-sm btn-ghost" onClick={() => setAll(!all)}>
          {all ? t('Свернуть@@list') : t('Показать всё ({n})', { n: items.length })}
        </button>
      )}
    </section>
  );
}

/** Привязать существующую задачу */
function TaskPicker({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const tasks = useTasks((s) => s.data?.tasks);
  const [q, setQ] = useState('');
  const linked = useMemo(() => new Set(linkedTaskIds(goal)), [goal]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (tasks ?? [])
      .filter((t) => isActive(t) && !linked.has(t.id) && (!s || t.title.toLowerCase().includes(s)))
      .slice(0, 80);
  }, [tasks, q, linked]);
  return (
    <Sheet onClose={onClose} title={t('Привязать задачу')} className="gl-picker" size="tall" width={520}>
      <div className="gl-search">
        <MagnifyingGlass size={16} />
        <input className="input" value={q} placeholder={t('Поиск задач')} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <div className="gl-pick-list">
        {list.length === 0 && <div className="empty small">{t('Нет подходящих задач')}</div>}
        {list.map((t) => (
          <button
            key={t.id}
            className="gl-pick-item"
            onClick={() => {
              linkTask(goal.id, t.id);
              onClose();
            }}
          >
            <span className="grow ellipsis">{t.title}</span>
            {t.date && <span className="tiny faint">{dayLabel(t.date)}</span>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
