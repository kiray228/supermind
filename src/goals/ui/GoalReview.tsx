import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowSquareOut, Check, Pause } from '@phosphor-icons/react';
import { nw, t } from '../../i18n/index';
import { todayYmd, toYmd } from '../../utils/mapTasks';
import { shortDate } from '../../tasks/model';
import { useFinance } from '../../finance/store';
import {
  CHECKIN_MOODS,
  goalPace,
  goalProgress,
  goalProgressInfo,
  isUnplanned,
  lastCheckin,
  linkedTaskIds,
  moodEmoji,
  moodLabel,
  progressSeries,
  recentRate,
  reviewGoals,
  seriesGain,
  stalledDays,
  stepDone,
  taskClosed,
  weekSummary,
  type CheckinMood,
  type Goal,
  type GoalsData,
  type TaskLookup,
} from '../model';
import { checkinGoal, finishReview, openGoal, openReview, setGoalsPrefs, setGoalStatus, toggleStageDone, toggleStep } from '../store';
import { areaColor, areaOf, ProgressBar, Sheet, useTaskLookup } from './parts';
import { TaskMini } from './Stages';
import { ManualSlider, PaceBlock, TargetBlock } from './GoalDetail';
import { SavingsBlock } from './Savings';
import { ReviewHabits } from './GoalHabits';
import { Switch } from '../../ui/kit/Switch';

type Answer = { mood?: CheckinMood; note: string };

/** Заметка из текста отметки «🟡 Есть риски — заметка» (подпись могла быть на другом языке) */
function checkinNote(text: string, mood?: CheckinMood): string {
  if (!mood || !text.startsWith(moodEmoji(mood))) return text;
  const i = text.indexOf(' — ');
  return i >= 0 ? text.slice(i + 3) : '';
}

const daysText = (n: number) => nw(n, 'день', 'дня', 'дней');

/** Перейти из обзора в карточку цели (обзор закрывается) */
function openFromReview(id: string) {
  openReview(false);
  openGoal(id);
}

/**
 * Обзор недели: по одной цели — прирост за неделю, темп, быстрое обновление прогресса,
 * «как идёт» (по плану / есть риски / не успеваю) и заметка. Отметки — в историю цели.
 * Сначала цели, которым нужно внимание: без движения, отстающие, просроченные.
 */
export function GoalReview({ data, onClose }: { data: GoalsData; onClose: () => void }) {
  const look = useTaskLookup();
  // копилки считаются по счёту — перерисовываемся при изменении финансов
  useFinance((s) => (data.goals.some((g) => g.mode === 'savings') ? s.data : null));
  const today = todayYmd();
  // порядок — на момент открытия: отметки по ходу обзора не должны переставлять цели
  const [ids] = useState(() => reviewGoals(data, look, today).map((g) => g.id));
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => {
    // повторный обзор в тот же день — с прежними ответами
    const out: Record<string, Answer> = {};
    for (const g of data.goals) {
      const c = lastCheckin(g);
      if (!c || toYmd(new Date(c.at)) !== today) continue;
      out[g.id] = { mood: c.mood, note: checkinNote(c.text, c.mood) };
    }
    return out;
  });
  const goals = ids.map((id) => data.goals.find((g) => g.id === id)).filter((g): g is Goal => !!g);
  const n = goals.length;
  const finished = i >= n;
  const goal = finished ? undefined : goals[i];

  const next = () => {
    const a = goal && answers[goal.id];
    if (goal && a) checkinGoal(goal.id, a.mood, a.note);
    if (i + 1 >= n) finishReview();
    setI(i + 1);
  };

  return (
    <Sheet
      onClose={onClose}
      title={t('Обзор недели')}
      className="gl-review"
      size="tall"
      width={560}
      primary={finished || !n ? { label: t('Закрыть'), onClick: onClose } : { label: i + 1 >= n ? t('Готово') : t('Дальше'), onClick: next }}
      secondary={!finished && i > 0 ? { label: t('Назад'), onClick: () => setI(i - 1) } : undefined}
    >
      {!n ? (
        <div className="empty">{t('Нет активных целей — обзор появится, когда вы поставите цель')}</div>
      ) : finished ? (
        <ReviewDone data={data} look={look} today={today} answers={answers} />
      ) : (
        goal && (
          <>
            <div className="gl-rv-steps" aria-hidden>
              {goals.map((g, k) => (
                <i key={g.id} className={k < i ? 'is-done' : k === i ? 'is-now' : ''} />
              ))}
            </div>
            <div className="tiny faint gl-rv-count">{t('Цель {i} из {n}', { i: i + 1, n })}</div>
            <ReviewStep key={goal.id} goal={goal} data={data} look={look} today={today} answer={answers[goal.id]} onAnswer={(a) => setAnswers({ ...answers, [goal.id]: a })} />
          </>
        )
      )}
    </Sheet>
  );
}

function ReviewStep({ goal, data, look, today, answer, onAnswer }: { goal: Goal; data: GoalsData; look: TaskLookup; today: string; answer?: Answer; onAnswer: (a: Answer) => void }) {
  const area = areaOf(data, goal.areaId);
  const color = areaColor(area);
  const pct = goalProgress(goal, look);
  const series = progressSeries(goal, look, today);
  const pace = goalPace(goal, goalProgressInfo(goal, look), today, recentRate(series, today));
  // плана ещё нет — вместо процента, сколько сделано
  const loose = isUnplanned(goal);
  const made = loose ? goalProgressInfo(goal, look).done : 0;
  const paced = pace.state === 'on' || pace.state === 'ahead' || pace.state === 'behind';
  const week = seriesGain(series, 7, today);
  const stalled = stalledDays(goal, look, today);
  const last = lastCheckin(goal);
  const lastShown = last && toYmd(new Date(last.at)) !== today ? last : undefined;
  const a = answer ?? { note: '' };
  return (
    <div className="gl-rv" style={{ '--c': color } as CSSProperties}>
      <button className="gl-rv-head" onClick={() => openFromReview(goal.id)} title={t('Открыть цель')}>
        <span className="gl-rv-emoji">{goal.emoji || '🎯'}</span>
        <span className="grow gl-rv-name">
          <span className="gl-rv-title">{goal.title || t('Без названия')}</span>
          {area && <span className="tiny faint">{area.name}</span>}
        </span>
        <ArrowSquareOut size={16} className="gl-rv-open" />
      </button>
      <div className="gl-rv-bar">
        <ProgressBar pct={pct} color={color} mark={paced ? pace.expected : undefined} />
        {!loose && <b>{pct}%</b>}
      </div>
      <div className={'small gl-rv-week' + (week !== null && week > 0.5 ? ' is-up' : '')}>
        {loose
          ? made
            ? t('сделано: {steps}', { steps: nw(made, 'шаг', 'шага', 'шагов') })
            : t('Начало пути')
          : week === null
          ? t('Цели меньше недели')
          : week > 0.5
            ? t('За неделю: {gain}', { gain: `+${Math.round(week)}%` })
            : week < -0.5
              ? t('За неделю: {gain}', { gain: `−${Math.round(-week)}%` })
              : t('За неделю без изменений')}
      </div>
      {stalled !== null && (
        <div className="gl-rv-stall">
          <div className="small">
            <b>{t('Без движения {days}', { days: daysText(stalled) })}</b>
            <div className="tiny">{t('Сделайте маленький шаг, перенесите срок или честно отложите цель')}</div>
          </div>
          <button className="btn btn-sm btn-tinted" onClick={() => setGoalStatus(goal.id, 'paused')}>
            <Pause size={14} weight="bold" /> {t('Отложить')}
          </button>
        </div>
      )}
      <PaceBlock goal={goal} pace={pace} pct={pct} />

      <section className="gl-rv-sec">
        <div className="gl-rv-label">{t('Отметьте, что сделано')}</div>
        <QuickUpdate goal={goal} look={look} />
        <ReviewHabits goal={goal} today={today} />
      </section>

      <section className="gl-rv-sec">
        <div className="gl-rv-label" id={`rv-mood-${goal.id}`}>
          {t('Как идёт?')}
        </div>
        <div className="gl-moods" role="radiogroup" aria-labelledby={`rv-mood-${goal.id}`}>
          {CHECKIN_MOODS.map((m) => (
            <button key={m} role="radio" aria-checked={a.mood === m} className={'gl-mood is-' + m + (a.mood === m ? ' on' : '')} onClick={() => onAnswer({ ...a, mood: a.mood === m ? undefined : m })}>
              <i className={'gl-mood-dot is-' + m} aria-hidden />
              {moodLabel(m)}
            </button>
          ))}
        </div>
        <textarea
          className="textarea gl-rv-note"
          rows={2}
          value={a.note}
          placeholder={t('Что мешает или какой следующий шаг? (необязательно)')}
          onChange={(e) => onAnswer({ ...a, note: e.target.value })}
        />
        {lastShown && <div className="tiny faint">{t('В прошлый раз ({date}): {text}', { date: shortDate(toYmd(new Date(lastShown.at))), text: lastShown.text })}</div>}
      </section>
    </div>
  );
}

/** Быстрое обновление прогресса — как в карточке цели, по её способу подсчёта */
function QuickUpdate({ goal, look }: { goal: Goal; look: TaskLookup }) {
  if (goal.mode === 'manual') return <ManualSlider goal={goal} />;
  if (goal.mode === 'target') return <TargetBlock goal={goal} compact />;
  if (goal.mode === 'savings') return <SavingsBlock goal={goal} onEdit={() => openFromReview(goal.id)} />;
  return <NextItems goal={goal} look={look} />;
}

type Item = { key: string; kind: 'step'; stageId: string; stepId: string } | { key: string; kind: 'task'; taskId: string } | { key: string; kind: 'stage'; stageId: string };

/** Невыполненные шаги, задачи и этапы без шагов — по порядку */
function openItems(g: Goal, look: TaskLookup): Item[] {
  const out: Item[] = [];
  const task = (id: string) => {
    const tk = look(id);
    if (tk && !taskClosed(tk)) out.push({ key: id, kind: 'task', taskId: id });
  };
  if (g.mode === 'tasks') {
    linkedTaskIds(g).forEach(task);
    return out;
  }
  for (const st of g.stages) {
    for (const s of st.steps) if (!stepDone(s, look)) out.push({ key: s.id, kind: 'step', stageId: st.id, stepId: s.id });
    st.taskIds.forEach(task);
    if (!st.steps.length && !st.taskIds.length && !st.done) out.push({ key: st.id, kind: 'stage', stageId: st.id });
  }
  return out;
}

const SHOW = 4;

function NextItems({ goal, look }: { goal: Goal; look: TaskLookup }) {
  // список — на момент открытия: отмеченное остаётся на месте, отметку можно снять
  const [items] = useState(() => openItems(goal, look));
  if (!items.length)
    return (
      <div className="small muted">
        {t('Открытых шагов нет —')}{' '}
        <button className="gl-link" onClick={() => openFromReview(goal.id)}>
          {t('добавьте следующий в карточке цели')}
        </button>
      </div>
    );
  const shown = items.slice(0, SHOW);
  return (
    <div className="gl-rv-items">
      {shown.map((it) => {
        if (it.kind === 'task') return <TaskMini key={it.key} goalId={goal.id} taskId={it.taskId} look={look} fixed />;
        const st = goal.stages.find((x) => x.id === it.stageId);
        if (!st) return null;
        const step = it.kind === 'step' ? st.steps.find((x) => x.id === it.stepId) : undefined;
        if (it.kind === 'step' && !step) return null;
        const done = step ? stepDone(step, look) : !!st.done;
        const toggle = () => (step ? toggleStep(goal.id, st.id, step.id) : toggleStageDone(goal.id, st.id));
        return (
          <div key={it.key} className={'gl-item' + (done ? ' is-done' : '')}>
            <button className={'gl-check' + (done ? ' on' : '')} onClick={toggle} aria-label={done ? t('Снять отметку') : t('Выполнить шаг')}>
              {done && <Check size={13} weight="bold" />}
            </button>
            <span className="grow gl-rv-item-text">
              {step ? step.title : st.title}
              {step && goal.stages.length > 1 && <span className="tiny faint"> · {st.title}</span>}
            </span>
          </div>
        );
      })}
      {items.length > SHOW && (
        <button className="gl-link tiny" onClick={() => openFromReview(goal.id)}>
          {t('Ещё {n} — в карточке цели', { n: items.length - SHOW })}
        </button>
      )}
    </div>
  );
}

function ReviewDone({ data, look, today, answers }: { data: GoalsData; look: TaskLookup; today: string; answers: Record<string, Answer> }) {
  const s = weekSummary(data, look, today);
  const moods = CHECKIN_MOODS.map((m) => [m, Object.values(answers).filter((a) => a.mood === m).length] as const).filter(([, c]) => c > 0);
  return (
    <div className="gl-rv-done">
      <div className="gl-rv-done-emoji" aria-hidden>
        🎉
      </div>
      <h3>{t('Обзор готов')}</h3>
      <div className="small muted">{t('Следующий — через неделю. Маленький шаг сегодня лучше большого «потом».')}</div>
      <div className="gl-rv-stats">
        <div>
          <b>{s.moved}</b>
          <span>{t('двинулись за неделю')}</span>
        </div>
        <div className={s.stalled ? 'is-warn' : ''}>
          <b>{s.stalled}</b>
          <span>{t('без движения')}</span>
        </div>
        <div>
          <b>{s.active}</b>
          <span>{t('в работе')}</span>
        </div>
      </div>
      {moods.length > 0 && (
        <div className="gl-rv-moods small">
          {moods.map(([m, c]) => (
            <span key={m}>
              <i className={'gl-mood-dot is-' + m} aria-hidden /> {moodLabel(m)}: <b>{c}</b>
            </span>
          ))}
        </div>
      )}
      {/* переключатель первым: подпись встанет слева (общее правило для label с переключателем) */}
      <label className="gl-rv-remind">
        <Switch checked={!data.prefs.reviewOff} onChange={(v) => setGoalsPrefs({ reviewOff: !v })} label={t('Напоминать об обзоре по воскресеньям')} />
        <span className="grow small">{t('Напоминать об обзоре по воскресеньям')}</span>
      </label>
    </div>
  );
}
