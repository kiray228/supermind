/**
 * «Начать утро»: одна привычка на весь экран, таймер, «Готово» — и сразу следующая.
 * Отметки ставятся как обычно (день ежедневника), счёт времени — в routine.ts, открытие — в routineStore.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowUUpLeft, Check, NotePencil, Pause, Play, Timer } from '@phosphor-icons/react';
import { ArrowLeft } from '../ui/dirIcons';
import type { Habit, PlannerData, PlannerDay } from '../types';
import { Sheet } from '../ui/sheet/Sheet';
import { Button } from '../ui/kit/Button';
import { hapticSelect, hapticSuccess } from '../ui/haptics';
import { celebrate } from '../ui/celebrate';
import { toast } from '../store/appStore';
import { nw, t } from '../i18n/index';
import { HabitNoteSheet } from './dayNoteUi';
import { dayNoteOf, withDayNote } from './dayNotes';
import { holdAwake } from './awake';
import { countOn, doneOn, durationLabel, PARTS, targetOf, timesOf, unitText, withCount } from './model';
import { addTime, clockText, currentId, doneIds, elapsedMin, finishStep, leftMs, MINUTE, pauseRun, prevIndex, reopenStep, resumeRun, retrySkipped, skippedIds, stepBack, wakeRun, type RoutineRun } from './routine';
import { getRun, setRun, useRun } from './routineStore';
import { editDay, noteHabitDone } from './store';
import { usePlannerLive } from './usePlanner';
import './routine.css';

/** Сколько видно «8 из 8», прежде чем идти дальше, мс */
const FULL_MS = 450;

const titleOf = (r: RoutineRun) => (r.part === 'any' || r.part === 'one' ? t('Привычки') : PARTS.find((p) => p.id === r.part)!.label);

/** Время для таймера: тикает, только пока таймер идёт */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export function RoutinePlayer({ onClose }: { onClose: () => void }) {
  const run = useRun();
  const data = usePlannerLive();
  /** шаг уже отмечен и вот-вот сменится: второе касание «Готово» не должно задеть следующую привычку */
  const leaving = useRef(false);
  const [noteOf, setNoteOf] = useState<string | null>(null);
  const ticking = !!run && run.at != null;
  // между тиками время могло уйти вперёд (нажали кнопку) — берём не раньше начала шага
  const now = Math.max(useNow(ticking), run?.at ?? 0);

  // экран не гаснет, пока проход открыт и не на паузе
  const awake = !!run && run.endedAt == null && run.pausedAt == null;
  useEffect(() => (awake ? holdAwake() : undefined), [awake]);

  // «видели в последний раз»: по нему после закрытого приложения отличаем дело от перерыва
  useEffect(() => {
    const seen = () => {
      const r = getRun();
      if (!r || r.endedAt != null) return;
      setRun(document.visibilityState === 'visible' ? wakeRun(r, Date.now()) : { ...r, seen: Date.now() });
    };
    const beat = setInterval(() => document.visibilityState === 'visible' && seen(), 20_000);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pagehide', seen);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pagehide', seen);
    };
  }, []);

  const left = run ? leftMs(run, now) : null;
  const id = run ? currentId(run) : undefined;
  const up = left === 0 && !!id && run!.res[id] !== 'done';
  // сигнал — один раз на шаг и только если таймер дошёл до нуля при нас
  const rung = useRef<string | null>(null);
  useEffect(() => {
    if (!id || left === null) return;
    if (left > 0) rung.current = null;
    else if (up && ticking && rung.current !== id) {
      rung.current = id;
      hapticSuccess();
      void import('../focus/audio').then((m) => m.playEnd('chime'));
    }
  }, [id, left, up, ticking]);

  const habits = useMemo(() => data?.habits ?? [], [data]);
  const close = () => {
    const r = getRun();
    // закрыли посередине — пауза: «Продолжить» вернёт сюда же
    setRun(r && r.endedAt == null ? pauseRun(r, Date.now()) : null);
    onClose();
  };

  if (!run || !data) return null;
  const day: PlannerDay | undefined = data.days[run.day];
  const h = habits.find((x) => x.id === id && !x.deleted);
  const openNote = habits.find((x) => x.id === noteOf);
  const noteSheet = openNote && (
    <HabitNoteSheet
      h={openNote}
      ymd={run.day}
      today={run.day}
      value={dayNoteOf(day, openNote.id)}
      onSave={(text) => void editDay(run.day, (d) => withDayNote(d, openNote.id, text)).catch(() => toast(t('Не удалось сохранить')))}
      onClose={() => setNoteOf(null)}
    />
  );

  if (run.endedAt != null || !id) {
    return (
      <>
        <Finish run={run} data={data} onNote={setNoteOf} onClose={close} />
        {noteSheet}
      </>
    );
  }

  const step = (fn: (r: RoutineRun, at: number) => RoutineRun) => {
    const r = getRun();
    if (r) setRun(fn(r, Date.now()));
  };
  const finish = (how: 'done' | 'skip', p: PlannerData) => {
    step((r, at) => finishStep(r, how, p.days, p.habits, at));
    const r = getRun();
    if (r?.endedAt == null) return;
    // оценку приложения просим в конце, а не посреди зарядки
    for (const x of doneIds(r)) {
      const d = p.habits.find((y) => y.id === x);
      if (d) noteHabitDone(p.days, d, r.day);
    }
    if (doneIds(r).length > 1 && !skippedIds(r).length) celebrate();
  };

  const goal = h ? targetOf(h) : 1;
  const slots = h ? timesOf(h) : [];
  const count = h ? countOn(day, h) : 0;
  /** счётчик «8 стаканов»: «Готово» прибавляет по одному. «Утром и вечером» — один приём за раз */
  const counter = goal > 1 && !slots.length;
  const marked = run.res[id] === 'done';
  const paused = run.pausedAt != null;

  const change = async (x: Habit, by: 1 | -1, then: (p: PlannerData) => void | Promise<void>) => {
    // «+1» можно нажимать быстро: правки встают в очередь; ждёт только смена шага
    if (leaving.current) return;
    if (!counter) leaving.current = true;
    hapticSelect();
    try {
      await then(await editDay(run.day, (d) => withCount(d, x, countOn(d, x) + by)));
    } catch {
      toast(t('Не удалось отметить привычку'));
    } finally {
      if (!counter) leaving.current = false;
    }
  };
  const mark = (x: Habit) =>
    change(x, 1, async (p) => {
      if (!counter) return finish('done', p);
      if (leaving.current || !doneOn(p.days, x, run.day)) return;
      leaving.current = true;
      await new Promise((r) => setTimeout(r, FULL_MS));
      leaving.current = false;
      finish('done', p);
    });
  const unmark = (x: Habit) => change(x, -1, () => step((r, at) => reopenStep(r, habits, at)));
  const skip = () => {
    if (leaving.current) return;
    hapticSelect();
    finish('skip', data);
  };

  const back = prevIndex(run, habits) >= 0;
  const nextHabit = run.ids
    .slice(run.i + 1)
    .map((x) => habits.find((y) => y.id === x))
    .find((x) => x && !x.deleted && !x.archived && run.res[x.id] !== 'done');
  const note = h ? dayNoteOf(day, h.id) : '';
  const total = run.timers[id]?.total ?? 0;

  const primary = !h || marked ? { label: t('Дальше'), onClick: skip } : { label: counter && count + 1 < goal ? '+1' : t('Готово'), onClick: () => void mark(h) };
  const secondary = !h ? undefined : marked ? { label: t('Снять отметку'), onClick: () => void unmark(h) } : { label: counter && count > 0 ? t('Дальше') : t('Пропустить'), onClick: skip };

  return (
    <>
      <Sheet
        title={titleOf(run)}
        trail={run.ids.length > 1 && <span className="rn-count">{t('{n} из {total}', { n: run.i + 1, total: run.ids.length })}</span>}
        size="full"
        width={440}
        className="rn-sheet"
        onClose={close}
        initialFocus="primary"
        primary={primary}
        secondary={secondary}
      >
        <div className={`rn${paused ? ' paused' : ''}${up ? ' up' : ''}`} style={{ '--hc': h?.color } as CSSProperties}>
          {run.ids.length > 1 && (
            <div className="rn-steps" aria-hidden="true">
              {run.ids.map((x, k) => (
                <i key={x} className={k === run.i ? 'cur' : (run.res[x] ?? '')} />
              ))}
            </div>
          )}
          <div className="rn-main" key={id}>
            <div className="rn-dial">
              {total > 0 && <Dial left={left ?? 0} total={total} />}
              <span className="rn-ic" aria-hidden="true">
                {h?.icon ?? '🔥'}
              </span>
              {marked && (
                <span className="rn-ok">
                  <Check size={20} weight="bold" />
                </span>
              )}
            </div>
            {left !== null && (
              <div className="rn-time" role="timer" aria-label={t('Осталось {time}', { time: clockText(left) })}>
                {clockText(left)}
              </div>
            )}
            <h3 className="rn-name" aria-live="polite">
              {h?.name ?? t('Привычка удалена')}
            </h3>
            <div className="rn-meta">
              {[
                paused ? t('Пауза') : up ? t('Время вышло') : marked ? t('Отмечено') : '',
                counter ? `${count} / ${goal} ${unitText(h!)}`.trim() : (slots[Math.min(count, slots.length - 1)] ?? ''),
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {h?.note && <p className="rn-note">{h.note}</p>}
            {h && (
              <button type="button" className={`rn-write${note ? ' has' : ''}`} onClick={() => setNoteOf(h.id)}>
                <NotePencil size={17} aria-hidden="true" />
                <span>{note || t('Записать@@habit')}</span>
              </button>
            )}
          </div>
          {nextHabit && (
            <div className="rn-next">
              {t('Дальше: {name}', { name: `${nextHabit.icon ? `${nextHabit.icon} ` : ''}${nextHabit.name}` })}
              {nextHabit.duration ? ` · ${durationLabel(nextHabit.duration)}` : ''}
            </div>
          )}
          <div className="rn-tools">
            <Button size="m" kind="quiet" icon={<ArrowLeft size={18} weight="bold" />} disabled={!back} onClick={() => step((r, at) => stepBack(r, habits, at))}>
              {t('Назад')}
            </Button>
            <Button size="m" kind="quiet" icon={paused ? <Play size={18} weight="fill" /> : <Pause size={18} weight="fill" />} onClick={() => step(paused ? resumeRun : pauseRun)}>
              {paused ? t('Продолжить') : t('Пауза')}
            </Button>
            <Button size="m" kind="quiet" icon={<Timer size={18} weight="bold" />} disabled={marked} onClick={() => step((r, at) => addTime(r, MINUTE, at))}>
              {t('+1 мин')}
            </Button>
          </div>
        </div>
      </Sheet>
      {noteSheet}
    </>
  );
}

/** Кольцо таймера: убывает от полного к пустому */
function Dial({ left, total }: { left: number; total: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <svg className="rn-ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r={r} />
      {left > 0 && <circle className="bar" cx="50" cy="50" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - left / total)} transform="rotate(-90 50 50)" />}
    </svg>
  );
}

const finishTitle = (r: RoutineRun) => {
  if (r.part === 'morning') return t('Утро готово');
  if (r.part === 'day') return t('Дневные привычки сделаны');
  if (r.part === 'evening') return t('Вечер готов');
  return t('Всё сделано');
};

function Finish({ run, data, onNote, onClose }: { run: RoutineRun; data: PlannerData; onNote: (id: string) => void; onClose: () => void }) {
  const day = data.days[run.day];
  const done = doneIds(run);
  const skipped = skippedIds(run);
  const list = run.ids.map((id) => data.habits.find((h) => h.id === id)).filter((h): h is Habit => !!h && !h.deleted);
  const again = retrySkipped(run, data.days, data.habits, run.endedAt ?? run.seen) !== run;
  const time = nw(elapsedMin(run, run.seen), 'минута', 'минуты', 'минут');
  return (
    <Sheet
      title={titleOf(run)}
      size="full"
      width={440}
      className="rn-sheet"
      onClose={onClose}
      initialFocus="primary"
      primary={{ label: t('Закрыть'), onClick: onClose }}
      secondary={again ? { label: t('К пропущенным'), onClick: () => setRun(retrySkipped(run, data.days, data.habits, Date.now())) } : undefined}
    >
      <div className="rn">
        <div className="rn-main">
          <span className={`rn-fin${skipped.length ? ' part' : ''}`} aria-hidden="true">
            {skipped.length ? `${done.length}/${run.ids.length}` : <Check size={56} weight="bold" />}
          </span>
          <h3 className="rn-name">{skipped.length ? t('Сделано {n} из {total}', { n: done.length, total: run.ids.length }) : finishTitle(run)}</h3>
          <div className="rn-meta">{time}</div>
        </div>
        <div className="rn-list">
          {list.map((h) => {
            const ok = run.res[h.id] === 'done';
            const note = dayNoteOf(day, h.id);
            return (
              <button key={h.id} type="button" className={`rn-row${ok ? ' ok' : ''}`} onClick={() => onNote(h.id)} aria-label={t('Запись: {name}', { name: h.name })}>
                <span className="rn-row-ic" aria-hidden="true">
                  {h.icon ?? '🔥'}
                </span>
                <span className="rn-row-x">
                  <b>{h.name}</b>
                  <small>{note || (ok ? t('Записать@@habit') : t('пропущено'))}</small>
                </span>
                {ok ? <Check size={20} weight="bold" className="rn-row-ok" /> : <ArrowUUpLeft size={18} className="rn-row-skip" />}
              </button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}

