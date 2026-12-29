/**
 * Полноэкранный режим фокуса: растущая планета, «Планета открыта» и «Планета рассыпалась».
 * Перекрывает всё, кроме экрана замка и входа. В строгой фазе закрыть его нельзя — только «Сдаться».
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { ArrowClockwise, CaretDown, Check, Coffee, Flag, LockSimple, Pause, Planet, Play, PushPin, ShieldCheck, Sparkle, SpeakerHigh, SpeakerSlash, Stop, X } from '@phosphor-icons/react';
import { durationLabel, isActive } from '../tasks/model';
import { setFocusNote, toggleDone, updateChecklist, useTasks } from '../tasks/store';
import {
  dropResult,
  elapsedMs,
  formatMs,
  giveUp,
  growthOf,
  isFocusActive,
  isStrictWork,
  pause,
  remainingMs,
  resume,
  setSmall,
  spendShield,
  start,
  startAnother,
  stop,
  useFocus,
  type FocusResult,
} from '../tasks/focusTimer';
import { useLock } from '../ui/lock';
import { coverHidden, coverScreen } from '../ui/dialogs';
import { useApp } from '../store/appStore';
import { haptic } from '../editor/touch';
import { todayYmd, toYmd } from '../utils/mapTasks';
import { t, tn } from '../i18n/index';
import { refreshPinned, useGuard } from './guard';
import { AsteroidThumb, PlanetCanvas } from './PlanetCanvas';
import { buildGalaxy, newlyUnlocked, planetName, planetType, rng, stageLabel, totalMinutes, type PlanetId } from './planets';
import { paintDust } from './render';
import { paintStars } from './stars';
import { GRACE_MS } from './strict';
import { setFocusTab, type FocusTab } from './tab';
import { SoundPicker } from './SoundPicker';
import { BreathButton } from './Breath';
import './layer.css';

const PHRASES = [
  t('Одно дело. Один шаг. Один мир.'),
  t('Дышите ровно — планета растёт вместе с вами.'),
  t('Большие миры рождаются медленно.'),
  t('Мысли уплыли? Мягко верните их к делу.'),
  t('Остальное подождёт. Сейчас — только это.'),
  t('Каждая минута становится частью новой планеты.'),
  t('Тишина — лучшее топливо для звёзд.'),
  t('Вы здесь — и этого достаточно.'),
];
const PHRASE_MS = 45_000;

/** Сколько держать «Сдаться» */
const HOLD_MS = 2000;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

// ---------- Размер сцены ----------

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};
/** Телефон боком: планета слева, всё остальное справа */
const isFlat = () => window.innerHeight < 540 && window.innerWidth > window.innerHeight;
function stageSize() {
  const { innerWidth: w, innerHeight: h } = window;
  return Math.round(isFlat() ? Math.min(w * 0.46, h - 24, 420) : Math.min(w - 20, h * 0.46, 480));
}

/** Escape и «назад» на этом экране */
function useCover(fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => coverScreen(() => ref.current()), []);
}

// ---------- Слой ----------

export default function FocusLayer() {
  const result = useFocus((s) => s.result);
  const locked = useLock((s) => s.locked);
  const ref = useRef<HTMLDivElement>(null);
  useTrap(ref);
  return (
    <div ref={ref} className="foz-layer" role="dialog" aria-modal="true" aria-label={t('Фокус')} tabIndex={-1} inert={locked}>
      <Sky />
      {!result ? <Session /> : result.kind === 'done' ? <Done key={result.start} r={result} /> : <Broken key={result.start} r={result} />}
    </div>
  );
}

/** Клавиши и фокус не уходят под слой: ни Tab, ни сочетания карт и поиска */
function useTrap(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const before = document.activeElement as HTMLElement | null;
    // закрыть клавиатуру телефона и увести фокус из полей под слоем
    before?.blur?.();
    if (!coverHidden()) box.focus({ preventScroll: true });
    const keys = (e: Event) => {
      if (coverHidden()) return;
      if (e instanceof KeyboardEvent && e.type === 'keydown' && e.key === 'Tab') {
        const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        if (items.length) items[e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length].focus();
      }
      e.stopPropagation();
    };
    const focusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || box.contains(el) || coverHidden() || el.closest?.('.toast, .rm-stack')) return;
      box.focus({ preventScroll: true });
    };
    const types = ['keydown', 'keyup', 'keypress', 'paste', 'cut', 'copy'];
    for (const x of types) window.addEventListener(x, keys, true);
    document.addEventListener('focusin', focusIn);
    return () => {
      for (const x of types) window.removeEventListener(x, keys, true);
      document.removeEventListener('focusin', focusIn);
      // на телефоне фокус в поле открыл бы клавиатуру
      if (before?.isConnected && !coverHidden() && !window.matchMedia('(pointer: coarse)').matches) before.focus({ preventScroll: true });
    };
  }, [ref]);
}

function Sky() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let timer = 0;
    const paint = () => {
      const cv = ref.current;
      if (!cv) return;
      // туманность — цвета темы (у полотна color: var(--accent))
      paintStars(cv, cv.clientWidth, cv.clientHeight, 20, getComputedStyle(cv).color);
    };
    const later = () => {
      clearTimeout(timer);
      timer = window.setTimeout(paint, 150);
    };
    paint();
    window.addEventListener('resize', later);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', later);
    };
  }, []);
  return <canvas ref={ref} className="foz-sky" aria-hidden="true" />;
}

function Dust({ size, seed, color, half }: { size: number; seed: number; color: string; half: 'back' | 'front' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) paintDust(ref.current, size, seed, color);
  }, [size, seed, color]);
  return (
    <div className={`foz-dust ${half}`} aria-hidden="true">
      <div className="foz-dust-tilt">
        <canvas ref={ref} style={{ width: size, height: size }} />
      </div>
    </div>
  );
}

// ---------- Идёт сессия ----------

function Session() {
  const f = useFocus();
  const size = useSyncExternalStore(onResize, stageSize);
  const pinned = useGuard((s) => s.pinned);
  const [confirm, setConfirm] = useState(false);
  const [soundOpen, setSoundOpen] = useState(false);
  const strict = isStrictWork(f);
  const watch = f.mode === 'stopwatch';
  const now = Math.max(f.now, Date.now());
  const p = growthOf(f, now);
  const begun = f.sessionStart ?? 0;
  const type = planetType(f.planet)?.id ?? 'oasis';
  // секундомер растит планету за час
  const minutes = watch ? 60 : Math.round(f.total / 60000);
  const saved = f.graceAt != null && now - f.graceAt >= 0 && now - f.graceAt < 7000;

  useCover(() => {
    if (confirm) setConfirm(false);
    else if (!strict) setSmall(true);
  });

  // вернулись вовремя — лёгкий отклик
  useEffect(() => {
    if (f.graceAt) haptic(20);
  }, [f.graceAt]);
  // экран могли открепить жестом
  useEffect(() => {
    if (!strict) return;
    const id = setInterval(() => void refreshPinned(), 15_000);
    return () => clearInterval(id);
  }, [strict]);

  const sound = f.noise !== 'none';
  const sec = Math.round(GRACE_MS / 1000);
  const guard = !strict
    ? ''
    : pinned
      ? t('Экран закреплён до конца таймера')
      : pinned === false
        ? t('Экран не закреплён: не выходите из приложения дольше {n} с', { n: sec })
        : t('Не выходите из приложения дольше {n} с', { n: sec });

  return (
    <div className="foz-screen">
      <div className="foz-top">
        {strict ? (
          <span className="foz-badge">
            <LockSimple size={15} weight="fill" /> {t('Строгий режим')}
          </span>
        ) : (
          <button className="foz-icon" onClick={() => setSmall(true)} aria-label={t('Свернуть@@screen')} title={t('Свернуть@@screen')}>
            <CaretDown size={22} weight="bold" />
          </button>
        )}
        <button
          className={'foz-icon' + (sound ? ' on' : '')}
          onClick={() => setSoundOpen((o) => !o)}
          aria-expanded={soundOpen}
          aria-label={t('Фоновый звук')}
          title={t('Фоновый звук')}
        >
          {sound ? <SpeakerHigh size={21} weight="fill" /> : <SpeakerSlash size={21} weight="fill" />}
        </button>
      </div>
      {soundOpen && (
        <div className="foz-sound" role="dialog" aria-label={t('Фоновый звук')}>
          <div className="foz-sound-head">
            <span>{t('Фоновый звук')}</span>
            <button className="foz-icon foz-sound-x" onClick={() => setSoundOpen(false)} aria-label={t('Закрыть')} title={t('Закрыть')}>
              <X size={18} weight="bold" />
            </button>
          </div>
          <SoundPicker compact />
        </div>
      )}

      <div className={'foz-stage' + (f.running ? '' : ' is-paused')} style={{ width: size, height: size, '--dust': Math.max(0, 1 - p * 1.5) } as CSSProperties}>
        {p < 0.67 && <Dust size={size} seed={begun % 1e9} color={planetType(type)!.color} half="back" />}
        <PlanetCanvas type={type} seed={begun} minutes={minutes} size={size} growth={Math.round(p * 400) / 400} spin={f.running} />
        {p < 0.67 && <Dust size={size} seed={begun % 1e9} color={planetType(type)!.color} half="front" />}
      </div>

      <div className="foz-info">
        <div className="foz-stage-name">{f.running ? stageLabel(p) : t('На паузе')}</div>
        <div className="foz-time" role="timer">
          {watch ? formatMs(elapsedMs(f, now)) : formatMs(remainingMs(f, now) + 999)}
        </div>
        {!watch && (
          <div className="foz-bar" aria-hidden="true">
            <i style={{ transform: `scaleX(${p})` }} />
          </div>
        )}
        <TaskCard id={f.taskId} />
        {!watch && f.phase !== 'work' && <BreathButton className="foz-btn fi-br-lay" />}
        <div className="foz-phrase">{saved ? <b role="status">{t('Вы вернулись вовремя — планета цела')}</b> : <Phrase at={now - begun} />}</div>
      </div>

      <div className="foz-foot">
        {strict ? (
          confirm ? (
            <GiveUpConfirm onClose={() => setConfirm(false)} />
          ) : (
            <>
              <div className="foz-guard">
                {pinned && <PushPin size={14} weight="fill" />}
                <span>{guard}</span>
              </div>
              <HoldButton onHold={giveUp} onKey={() => setConfirm(true)} />
            </>
          )
        ) : (
          <div className="foz-controls">
            <button className="foz-round" onClick={stop}>
              <Stop size={22} weight="fill" />
              <span>{t('Стоп')}</span>
            </button>
            <button className="foz-round main" onClick={f.running ? pause : resume}>
              {f.running ? <Pause size={26} weight="fill" /> : <Play size={26} weight="fill" />}
              <span>{f.running ? t('Пауза') : t('Дальше')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Phrase({ at }: { at: number }) {
  const i = Math.floor(Math.max(0, at) / PHRASE_MS) % PHRASES.length;
  return (
    <span key={i} className="foz-fade">
      {PHRASES[i]}
    </span>
  );
}

/** Задача сессии и её подзадачи */
function TaskCard({ id }: { id?: string }) {
  const task = useTasks((s) => (id ? s.data?.tasks.find((x) => x.id === id && !x.deleted) : undefined));
  if (!task) return null;
  const active = isActive(task);
  return (
    <div className="foz-task">
      <button className={'foz-task-row title' + (active ? '' : ' done')} disabled={!active} onClick={() => toggleDone(task.id)} aria-label={t('Выполнить задачу') + ': ' + (task.title || t('Без названия'))}>
        <i className="foz-check">{!active && <Check size={13} weight="bold" />}</i>
        <span>{task.title || t('Без названия')}</span>
      </button>
      {active && task.checklist.length > 0 && (
        <div className="foz-subtasks">
          {task.checklist.map((c) => (
            <button
              key={c.id}
              className={'foz-task-row' + (c.done ? ' done' : '')}
              role="checkbox"
              aria-checked={c.done}
              onClick={() => {
                haptic();
                updateChecklist(task.id, (list) => list.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)));
              }}
            >
              <i className="foz-check">{c.done && <Check size={13} weight="bold" />}</i>
              <span>{c.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** «Сдаться»: удерживать 2 секунды. С клавиатуры (и экранного диктора) — нажатие с подтверждением */
function HoldButton({ onHold, onKey }: { onHold: () => void; onKey: () => void }) {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef(0);
  const end = () => {
    clearTimeout(timer.current);
    timer.current = 0;
    setHolding(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      className={'foz-hold' + (holding ? ' holding' : '')}
      style={{ '--hold': `${HOLD_MS}ms` } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0 || timer.current) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setHolding(true);
        setHint(true);
        haptic();
        timer.current = window.setTimeout(() => {
          end();
          haptic(40);
          onHold();
        }, HOLD_MS);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // detail 0 — нажатие без указателя: Enter, Пробел, экранный диктор
        if (e.detail === 0) onKey();
      }}
    >
      <i aria-hidden="true" />
      <Flag size={17} weight="fill" />
      <span>{hint ? t('Удерживайте, чтобы сдаться') : t('Сдаться')}</span>
    </button>
  );
}

function GiveUpConfirm({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="foz-confirm" role="alertdialog" aria-label={t('Сдаться?')}>
      <b>{t('Сдаться?')}</b>
      <span>{t('Планета рассыплется, но минуты фокуса останутся в статистике.')}</span>
      <div className="foz-row">
        <button className="foz-btn" onClick={giveUp}>
          {t('Сдаться')}
        </button>
        <button ref={ref} className="foz-btn primary" onClick={onClose}>
          {t('Продолжить фокус')}
        </button>
      </div>
    </div>
  );
}

// ---------- Итоги ----------

/** Закрыть итог и открыть раздел «Фокус» на нужной вкладке (из открытой карты — с сохранением) */
async function openFocus(tab: FocusTab) {
  dropResult();
  setFocusTab(tab);
  if (useApp.getState().view !== 'editor') return useApp.getState().go('focus');
  const { leaveEditor } = await import('../actions');
  await leaveEditor('focus');
}

const useTaskTitle = (id?: string) =>
  useTasks((s) => {
    const task = id ? s.data?.tasks.find((x) => x.id === id) : undefined;
    return task ? task.title || t('Без названия') : '';
  });

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="foz-top end">
      <button className="foz-icon" onClick={onClick} aria-label={t('Закрыть')} title={t('Закрыть')}>
        <X size={20} weight="bold" />
      </button>
    </div>
  );
}

/** «Что успели?» — одна строка, по желанию: сохраняется сама, пропустить — просто нажать любую кнопку */
function NoteLine({ start: at }: { start: number }) {
  const [text, setText] = useState('');
  const live = useRef(text);
  /** печатали ли здесь: стёрли строку — убрать и запись */
  const typed = useRef(false);
  const save = () => {
    const s = useTasks.getState().data?.focus.find((x) => x.start === at);
    if (s && typed.current) setFocusNote(s.id, live.current);
  };
  useEffect(() => {
    live.current = text;
    const id = setTimeout(save, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  // экран закрыли, не дождавшись паузы
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => save, []);
  return (
    // форма: Enter приходит сюда событием submit (нажатия клавиш слой не выпускает — useTrap)
    <form
      className="foz-note-box"
      onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <input className="foz-note" value={text} maxLength={200} placeholder={t('Что успели?')} aria-label={t('Что успели?')} enterKeyHint="done" onChange={(e) => ((typed.current = true), setText(e.target.value))} />
    </form>
  );
}

function Done({ r }: { r: FocusResult }) {
  const size = useSyncExternalStore(onResize, stageSize);
  const type = r.planet as PlanetId;
  const focus = useTasks((s) => s.data?.focus);
  const title = useTaskTitle(r.taskId);
  const breakOn = useFocus((s) => s.mode === 'pomo' && s.phase !== 'work' && isFocusActive(s));
  const canBreak = useFocus((s) => s.mode === 'pomo' && s.phase !== 'work');
  const main = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => main.current?.focus({ preventScroll: true }), []);
  useCover(dropResult);

  const { today, opened } = useMemo(() => {
    const others = (focus ?? []).filter((s) => s.start !== r.start);
    const before = totalMinutes(others);
    const day = todayYmd();
    // сама сессия могла ещё не записаться — считаем её отдельно
    const same = buildGalaxy(others).planets.filter((x) => toYmd(new Date(x.start)) === day).length;
    return { today: same + (toYmd(new Date(r.start)) === day ? 1 : 0), opened: newlyUnlocked(before, before + r.minutes) };
  }, [focus, r]);

  return (
    <div className="foz-screen foz-result">
      <CloseButton onClick={dropResult} />
      <div className="foz-stage is-born" style={{ width: size, height: size }}>
        <i className="foz-flare" aria-hidden="true" />
        <PlanetCanvas type={type} seed={r.start} minutes={r.minutes} size={size} />
      </div>
      <div className="foz-info">
        <div className="foz-stage-name">{t('Планета открыта')}</div>
        <h2 className="foz-name">{planetName({ type, start: r.start })}</h2>
        <div className="foz-sub">{planetType(type)!.about}</div>
        <div className="foz-facts">
          <span>
            <b>{durationLabel(r.minutes)}</b>
            {t('фокуса')}
          </span>
          {today > 0 && (
            <span>
              <b>{today}</b>
              {t('{word} сегодня', { word: tn(today, 'планета', 'планеты', 'планет') })}
            </span>
          )}
        </div>
        {title && <div className="foz-sub ellipsis">{title}</div>}
        {opened.length > 0 && (
          <div className="foz-new">
            <Sparkle size={16} weight="fill" /> {t('Новый тип планет: {name}', { name: opened.map((x) => x.name).join(', ') })}
          </div>
        )}
        <NoteLine start={r.start} />
      </div>
      <div className="foz-foot">
        {canBreak ? (
          <button
            ref={main}
            className="foz-btn primary wide"
            onClick={() => {
              void openFocus('pomo');
              if (!breakOn) start();
            }}
          >
            <Coffee size={19} weight="fill" /> {breakOn ? t('К перерыву') : t('Начать перерыв')}
          </button>
        ) : (
          <button ref={main} className="foz-btn primary wide" onClick={startAnother}>
            <Play size={18} weight="fill" /> {t('Ещё сессия')}
          </button>
        )}
        <div className="foz-row">
          {canBreak && (
            <button className="foz-btn" onClick={startAnother}>
              {t('Ещё сессия')}
            </button>
          )}
          {canBreak && <BreathButton className="foz-btn" />}
          <button className="foz-btn" onClick={() => void openFocus('galaxy')}>
            <Planet size={18} weight="fill" /> {t('В галактику')}
          </button>
        </div>
      </div>
    </div>
  );
}

function Broken({ r }: { r: FocusResult }) {
  const size = useSyncExternalStore(onResize, stageSize);
  const main = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => main.current?.focus({ preventScroll: true }), []);
  // пока можно спасти «Щитом», случайный Escape или «назад» решения не принимает
  useCover(() => {
    if (!r.held) dropResult();
  });
  // время фазы может выйти, пока человек думает
  const [inTime, setInTime] = useState(() => Date.now() < r.endAt);
  useEffect(() => {
    if (!inTime) return;
    const id = setInterval(() => setInTime(Date.now() < r.endAt), 2000);
    return () => clearInterval(id);
  }, [inTime, r.endAt]);

  const rocks = useMemo(() => {
    const rand = rng(r.start % 1e9);
    return Array.from({ length: 11 }, (_, i) => {
      const a = (i / 11) * Math.PI * 2 + rand() * 0.5;
      const far = size * (i < 3 ? 0.06 + rand() * 0.08 : 0.17 + rand() * 0.2);
      return { x: Math.cos(a) * far, y: Math.sin(a) * far * 0.8, px: Math.round(size * (i < 3 ? 0.13 + rand() * 0.06 : 0.035 + rand() * 0.07)), turn: (rand() - 0.5) * 160, seed: Math.floor(rand() * 1e9) };
    });
  }, [r.start, size]);

  return (
    <div className="foz-screen foz-result">
      {r.held ? <div className="foz-top" /> : <CloseButton onClick={dropResult} />}
      <div className="foz-stage is-broken" style={{ width: size, height: size }} aria-hidden="true">
        <i className="foz-ember" />
        {rocks.map((k) => (
          <span key={k.seed} className="foz-rock" style={{ '--x': `${k.x}px`, '--y': `${k.y}px`, '--turn': `${k.turn}deg` } as CSSProperties}>
            <AsteroidThumb seed={k.seed} size={k.px} />
          </span>
        ))}
      </div>
      <div className="foz-info">
        <h2 className="foz-name">{t('Планета рассыпалась')}</h2>
        <div className="foz-sub">
          {r.reason === 'left'
            ? r.away
              ? t('Вас не было {time}. Так бывает — звёздной пыли хватит на новый мир.', { time: formatMs(r.away) })
              : t('Так бывает — звёздной пыли хватит на новый мир.')
            : t('Остановиться — тоже решение. Отдохните и попробуйте время покороче.')}
        </div>
        {r.minutes >= 1 && <div className="foz-sub">{t('Фокус {time} останется в статистике', { time: durationLabel(r.minutes) })}</div>}
      </div>
      <div className="foz-foot">
        {r.held && (
          <div className="foz-shield">
            <span>
              <b>{t('Был звонок или срочное дело?')}</b>
              {inTime ? t('Щит вернёт планету, и таймер пойдёт дальше. Один раз в день.') : t('Щит вернёт планету, и сессия засчитается. Один раз в день.')}
            </span>
            <button ref={main} className="foz-btn primary wide" onClick={spendShield}>
              <ShieldCheck size={20} weight="fill" /> {t('Спасти планету Щитом')}
            </button>
          </div>
        )}
        <div className="foz-row">
          <button ref={r.held ? undefined : main} className={'foz-btn' + (r.held ? '' : ' primary')} onClick={startAnother}>
            <ArrowClockwise size={18} weight="bold" /> {t('Начать снова')}
          </button>
          <button className="foz-btn" onClick={dropResult}>
            {t('Не сейчас')}
          </button>
        </div>
      </div>
    </div>
  );
}
