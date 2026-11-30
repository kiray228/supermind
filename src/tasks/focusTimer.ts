import { create } from 'zustand';
import { isNative } from '../platform';
import { DEFAULT_PREFS, type FocusSession } from './model';
import { t } from '../i18n/index';
import { addFocusSession, ensureTasks, useTasks } from './store';
import { guardCaps } from '../native/focusGuard';
import { afterShield, AwayGate, judgeAway, shieldReady, steadyEnd, workedMinutes, type Away } from '../focus/strict';
import { MIN_FULL_MIN, MIN_PLANET_MIN, pickPlanet, planetName, planetType, totalMinutes } from '../focus/planets';
import { readCopy, saveCopy, type Stamped } from '../focus/backup';
import { toast } from '../store/appStore';
import { todayYmd } from '../utils/mapTasks';

// ================= Глобальный таймер фокуса (помодоро / секундомер) =================
// Живёт вне компонентов: переход между разделами его не останавливает,
// состояние хранится в localStorage — после перезагрузки таймер продолжается.

export type FocusMode = 'pomo' | 'stopwatch';
export type FocusPhase = 'work' | 'short' | 'long';
export type NoiseKind = 'none' | 'white' | 'pink' | 'brown' | 'rain';

/** Чем кончилась сессия: экран «Планета открыта» или «Планета рассыпалась» */
export interface FocusResult {
  kind: 'done' | 'broken';
  /** рассыпалась: вышел из приложения или сдался сам */
  reason?: 'left' | 'gaveUp';
  start: number;
  /** момент конца: фаза закончилась, ушёл, сдался */
  at: number;
  /** когда фаза должна была кончиться (для «Щита») */
  endAt: number;
  total: number;
  minutes: number;
  planet: string;
  taskId?: string;
  /** сколько отсутствовал, мс */
  away?: number;
  /** можно спасти «Щитом»: сессия ещё не записана и ждёт решения */
  held?: boolean;
  /** когда итог появился */
  shownAt: number;
}

export interface FocusState {
  mode: FocusMode;
  phase: FocusPhase;
  running: boolean;
  /** помодоро: момент окончания фазы (пока идёт) */
  endAt: number | null;
  /** помодоро: сколько осталось мс (на паузе) */
  remaining: number | null;
  /** длительность текущей фазы, мс */
  total: number;
  /** секундомер: момент последнего запуска */
  startedAt: number | null;
  /** секундомер: накоплено мс до последней паузы */
  acc: number;
  /** начало текущей сессии; null — таймер не запущен */
  sessionStart: number | null;
  taskId?: string;
  /** выполнено помодоро в текущем цикле (до длинного перерыва) */
  completedPomos: number;
  noise: NoiseKind;
  /** громкость шума 0..1 */
  volume: number;
  /** «тик» для перерисовки, обновляется раз в секунду, пока таймер идёт */
  now: number;
  /** идёт строгая рабочая фаза: уход из приложения рассыпает планету, паузы нет */
  strict?: boolean;
  /** «Строгий режим» — выбор на этом устройстве; не выбирали — включён там, где телефон его поддерживает */
  strictOn?: boolean;
  /** тип планеты для следующих сессий; нет — «Случайная» */
  pick?: string;
  /** планета идущей сессии */
  planet?: string;
  /** полноэкранный режим свёрнут */
  small?: boolean;
  result?: FocusResult | null;
  /** день, когда потрачен «Щит» */
  shieldDay?: string;
  /** отсутствия, начавшиеся до этого момента, прощены «Щитом» */
  forgiven?: number;
  /** когда человек вернулся вовремя — показать, что планета цела */
  graceAt?: number;
  /** последний выбранный звук — для кнопки «Звук» */
  lastNoise?: NoiseKind;
}

/** Действия доступны и как функции модуля, и через useFocus.getState() */
export interface FocusActions {
  /** старт из открытого приложения самим человеком (строгий, если включён «Строгий режим») */
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  skip: () => void;
  setTask: (id: string | undefined) => void;
  setMode: (m: FocusMode) => void;
  setNoise: (n: NoiseKind) => void;
  setVolume: (v: number) => void;
}

const KEY = 'sm-focus';
const NID = 777001;

/** Повреждённая запись не должна запереть человека в полноэкранном режиме: непонятные сессию и итог отбрасываем */
export function saneState(raw: Partial<FocusState>): Partial<FocusState> {
  const num = (...v: unknown[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x));
  const s = { ...raw };
  const r = s.result;
  if (r && !((r.kind === 'done' || r.kind === 'broken') && num(r.start, r.at, r.endAt, r.total, r.minutes, r.shownAt) && planetType(r.planet))) s.result = null;
  if (s.sessionStart != null) {
    const ok = s.mode === 'stopwatch' ? num(s.sessionStart, s.acc) && (!s.running || num(s.startedAt)) : num(s.sessionStart, s.total, s.running ? s.endAt : s.remaining) && s.total! > 0;
    if (!ok) Object.assign(s, { running: false, endAt: null, remaining: null, startedAt: null, acc: 0, sessionStart: null, strict: false, total: DEFAULT_PREFS.pomo.work * 60000 });
  }
  return s;
}

/** Номер последней записи (см. focus/backup) */
let rev = 0;

function load(): Partial<FocusState> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<FocusState> & { rev?: number };
    if (!raw || typeof raw !== 'object') return {};
    const { rev: n, ...state } = raw;
    if (Number.isSafeInteger(n) && n! > 0) rev = n!;
    return saneState(state);
  } catch {
    return {};
  }
}

const DEFAULTS = {
  mode: 'pomo',
  phase: 'work',
  running: false,
  endAt: null,
  remaining: null,
  total: DEFAULT_PREFS.pomo.work * 60000,
  startedAt: null,
  acc: 0,
  sessionStart: null,
  completedPomos: 0,
  noise: 'none',
  volume: 0.5,
} satisfies Partial<FocusState>;

const initial: FocusState & FocusActions = {
  ...DEFAULTS,
  ...load(),
  now: Date.now(),
  start,
  pause,
  resume,
  stop,
  skip,
  setTask,
  setMode,
  setNoise,
  setVolume,
};

export const useFocus = create<FocusState & FocusActions>(() => initial);

const g = () => useFocus.getState();
const put = (p: Partial<FocusState>) => useFocus.setState(p);

// ---------- Сохранение ----------

/** Всё, кроме «тика» и действий */
const plain = (s: FocusState) => {
  const { now: _now, ...rest } = s;
  void _now;
  return JSON.stringify(rest);
};

let lastSaved = plain(initial);
/** копию прошлого запуска уже сверили — можно писать новую */
let copyReady = false;
/** состояние меняли после запуска: копия прошлого запуска больше не нужна */
let touched = false;

/** Записать в localStorage и (в приложении на телефоне) в копию */
function write() {
  rev++;
  const data = JSON.parse(lastSaved) as object;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...data, rev }));
  } catch {
    /* хранилище недоступно */
  }
  if (copyReady && isNative()) void saveCopy({ rev, data });
}

useFocus.subscribe((s) => {
  const str = plain(s);
  if (str !== lastSaved) {
    lastSaved = str;
    touched = true;
    write();
  }
  syncNoise();
});

/** Сверить состояние с копией прошлого запуска (null — копии нет): взять её, если она новее и ничего ещё не меняли */
export function applyCopy(copy: Stamped | null) {
  copyReady = true;
  if (copy && copy.rev > rev) {
    rev = copy.rev;
    if (!touched) {
      // полей, которых нет в копии, не должно остаться и здесь
      const s = g();
      const blank = Object.fromEntries(Object.entries(s).filter(([k, v]) => k !== 'now' && typeof v !== 'function').map(([k]) => [k, undefined]));
      put({ ...blank, ...DEFAULTS, ...saneState(copy.data as Partial<FocusState>), now: Date.now() });
      booting = isStrictWork(g());
      return;
    }
  }
  // копии нет или она старее — обновить её
  if (touched || (copy?.rev ?? 0) < rev) write();
}

// ---------- Вычисления ----------

export function pomoPrefs() {
  return useTasks.getState().data?.prefs.pomo ?? DEFAULT_PREFS.pomo;
}

/** Длительность фазы по настройкам, мс */
export function phaseMs(phase: FocusPhase): number {
  const p = pomoPrefs();
  const min = phase === 'work' ? p.work : phase === 'short' ? p.short : p.long;
  return Math.max(1, min || 1) * 60000;
}

export const isFocusActive = (s: FocusState) => s.sessionStart != null;

/** Помодоро: сколько осталось мс */
export function remainingMs(s: FocusState, now = Date.now()): number {
  if (s.running && s.endAt != null) return Math.max(0, s.endAt - now);
  if (s.remaining != null) return s.remaining;
  return phaseMs(s.phase);
}

/** Секундомер: сколько прошло мс */
export function elapsedMs(s: FocusState, now = Date.now()): number {
  return s.acc + (s.running && s.startedAt != null ? Math.max(0, now - s.startedAt) : 0);
}

/** Идёт строгая рабочая фаза */
export const isStrictWork = (s: FocusState): boolean => s.strict === true && s.mode === 'pomo' && s.phase === 'work' && s.running && s.endAt != null && s.sessionStart != null;

/** Рабочая часть сессии (идёт или на паузе) — растёт планета */
export const isGrowing = (s: FocusState): boolean => isFocusActive(s) && (s.mode === 'stopwatch' || s.phase === 'work');

/** Насколько выросла планета 0..1: помодоро — доля фазы, секундомер — доля часа */
export function growthOf(s: FocusState, now = Date.now()): number {
  if (!isGrowing(s)) return 0;
  return s.mode === 'stopwatch' ? Math.min(1, elapsedMs(s, now) / 3600000) : focusProgress(s, now);
}

/** «Строгий режим» сработает при следующем старте */
export const strictWanted = (s: FocusState = g()): boolean => guardCaps().leave && (s.strictOn ?? true);

const onScreen = () => typeof document === 'undefined' || document.visibilityState === 'visible';

/** Доля выполнения текущей фазы 0..1 (для секундомера — оборот за час) */
export function focusProgress(s: FocusState, now = Date.now()): number {
  if (s.mode === 'stopwatch') return (elapsedMs(s, now) % 3600000) / 3600000;
  const total = isFocusActive(s) ? s.total : phaseMs(s.phase);
  return total ? Math.min(1, Math.max(0, 1 - remainingMs(s, now) / total)) : 0;
}

/** «mm:ss» или «h:mm:ss» */
export function formatMs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

export const PHASE_LABEL: Record<FocusPhase, string> = { work: t('Фокус'), short: t('Короткий перерыв'), long: t('Длинный перерыв') };

type Extra = Pick<FocusSession, 'planet' | 'broken' | 'planned'>;

function record(start: number, minutes: number, taskId: string | undefined, kind: FocusSession['kind'], extra: Extra = {}) {
  if (minutes < 1) return;
  void ensureTasks()
    .then(() => addFocusSession({ start, minutes, ...(taskId ? { taskId } : {}), kind, ...extra }))
    .catch(() => {});
}

// ---------- Планета сессии ----------

const choosePlanet = (start: number) => pickPlanet(g().pick, totalMinutes(useTasks.getState().data?.focus ?? []), start);

/** Записать рабочую сессию s; full — фаза пройдена целиком. Вернёт итог, если выросла планета */
function recordWork(s: FocusState, minutes: number, at: number, full: boolean): FocusResult | null {
  const start = s.sessionStart ?? at - s.total;
  const kind = s.mode === 'stopwatch' ? 'stopwatch' : 'pomo';
  const grown = minutes >= (full ? MIN_FULL_MIN : MIN_PLANET_MIN);
  const planet = planetType(s.planet)?.id ?? choosePlanet(start);
  record(start, minutes, s.taskId, kind, { ...(grown ? { planet } : {}), ...(kind === 'pomo' ? { planned: Math.round(s.total / 60000) } : {}) });
  if (!grown) return null;
  return { kind: 'done', start, at, endAt: at, total: s.total, minutes, planet, ...(s.taskId ? { taskId: s.taskId } : {}), shownAt: Date.now() };
}

/** Планета выросла: в полноэкранном режиме — экран «Планета открыта», в свёрнутом — не мешаем, только строка */
function reveal(r: FocusResult | null) {
  if (!r) return;
  if (!g().small) put({ result: r });
  else toast(t('Планета открыта: {name}', { name: planetName({ type: planetType(r.planet)!.id, start: r.start }) }));
}

const saveBroken = (r: FocusResult) =>
  record(r.start, r.minutes, r.taskId, 'pomo', { planet: r.planet, broken: true, planned: Math.round(r.total / 60000) });

/** Закрыть итог. Если «Щит» не понадобился — записать рассыпавшуюся сессию */
export function dropResult() {
  const r = g().result;
  if (!r) return;
  put({ result: null });
  if (r.held) saveBroken(r);
}

// ---------- Строгий режим ----------

const gate = new AwayGate();
/** приложение перезапустили посреди строгой фазы: ждём, не было ли отсутствия (focus/guard) */
let booting = isStrictWork(initial);

/** Охрана разобралась с отсутствием до перезапуска */
export function guardBooted() {
  booting = false;
  gate.resolved(Date.now());
  tick();
}

/** Вернулись из другого приложения — решить, цела ли планета. Повторное событие ничего не меняет */
export function resolveAway(a: Away) {
  const now = Date.now();
  gate.resolved(now);
  const s = g();
  if (!isStrictWork(s) || (s.forgiven != null && a.from <= s.forgiven)) return;
  const v = judgeAway({ start: s.sessionStart!, endAt: s.endAt!, total: s.total }, a, now);
  if (v.kind === 'broken') return breakWork(v.at, 'left', a.to - a.from);
  if (v.kind === 'shift') {
    put({ endAt: v.endAt });
    scheduleNative();
  } else if (v.kind === 'grace') put({ graceAt: now });
  tick();
}

/** Строгая фаза прервана в момент at: планета рассыпалась */
function breakWork(at: number, reason: 'left' | 'gaveUp', away?: number) {
  const s = g();
  if (!isStrictWork(s)) return;
  const work = { start: s.sessionStart!, endAt: s.endAt!, total: s.total };
  const result: FocusResult = {
    kind: 'broken',
    reason,
    ...work,
    at,
    minutes: workedMinutes(work, at),
    planet: planetType(s.planet)?.id ?? choosePlanet(work.start),
    ...(s.taskId ? { taskId: s.taskId } : {}),
    ...(away ? { away } : {}),
    ...(reason === 'left' && shieldReady(s.shieldDay, todayYmd()) ? { held: true } : {}),
    shownAt: Date.now(),
  };
  put({ running: false, endAt: null, remaining: null, sessionStart: null, strict: false, forgiven: undefined, phase: 'work', total: phaseMs('work'), result, now: Date.now() });
  cancelNative();
  if (!result.held) saveBroken(result);
}

/** «Сдаться» — единственный выход из строгой фазы */
export function giveUp() {
  breakWork(Date.now(), 'gaveUp');
}

/** «Щит»: время отсутствия не нарушает — таймер продолжается, а если время вышло, сессия засчитана */
export function spendShield() {
  const r = g().result;
  const today = todayYmd();
  if (!r?.held || !shieldReady(g().shieldDay, today)) return;
  const now = Date.now();
  const next = afterShield(r, now);
  ensureTicker();
  armStrict(now);
  put({
    mode: 'pomo',
    phase: 'work',
    running: true,
    strict: true,
    endAt: next.done ? r.endAt : next.endAt,
    remaining: null,
    total: r.total,
    sessionStart: r.start,
    planet: r.planet,
    taskId: r.taskId,
    small: false,
    result: null,
    shieldDay: today,
    forgiven: now,
    graceAt: undefined,
    now,
  });
  // время уже вышло — tick засчитает сессию
  if (next.done) tick();
  else scheduleNative();
}

/** Сессия фокуса завершена — маленький праздник (модуль подгружается только тогда) */
function cheer() {
  void import('../ui/celebrate').then((m) => m.celebrate()).catch(() => {});
}

// ---------- Управление ----------

export function start() {
  begin(true);
}

/** Старт с виджета, экрана блокировки или через Siri — всегда обычный, без строгости */
export function startPlain() {
  begin(false);
}

/** Ещё одна рабочая сессия (перерыв, если он был, пропускается) */
export function startAnother() {
  dropResult();
  if (g().mode === 'pomo' && g().phase !== 'work') skip();
  start();
}

function begin(byHand: boolean) {
  const s = g();
  if (isFocusActive(s)) {
    if (!s.running) resume();
    return;
  }
  dropResult();
  const now = Date.now();
  askPermission();
  ensureTicker();
  if (s.mode === 'stopwatch') {
    put({ running: true, startedAt: now, acc: 0, sessionStart: now, strict: false, planet: choosePlanet(now), small: false, now });
    return;
  }
  const total = phaseMs(s.phase);
  const work = s.phase === 'work';
  const strict = work && byHand && onScreen() && strictWanted(s);
  if (strict) armStrict(now);
  put({ running: true, endAt: now + total, total, remaining: null, sessionStart: now, now, strict, forgiven: undefined, graceAt: undefined, ...(work ? { planet: choosePlanet(now), small: false } : {}) });
  scheduleNative();
}

/** Новая строгая фаза: прошлых отсутствий нет, охрана включится сама по состоянию таймера */
function armStrict(now: number) {
  booting = false;
  gate.resolved(now);
  void startGuard();
}

let guardStarted: Promise<void> | null = null;
/** Подключить охрану (один раз); не загрузилась — таймер работает как обычный */
function startGuard(): Promise<void> {
  return (guardStarted ??= import('../focus/guard')
    .then((m) => m.initGuard())
    .catch(() => {
      guardStarted = null;
      if (booting) guardBooted();
    }));
}

export function pause() {
  const s = g();
  if (!s.running || isStrictWork(s)) return;
  const now = Date.now();
  if (s.mode === 'stopwatch') put({ running: false, acc: elapsedMs(s, now), startedAt: null, now });
  else {
    put({ running: false, remaining: remainingMs(s, now), endAt: null, now });
    cancelNative();
  }
}

export function resume() {
  const s = g();
  if (s.running || !isFocusActive(s)) return;
  const now = Date.now();
  ensureTicker();
  if (s.mode === 'stopwatch') put({ running: true, startedAt: now, now });
  else {
    put({ running: true, endAt: now + (s.remaining ?? s.total), remaining: null, now });
    scheduleNative();
  }
}

/** Остановить без вопросов; если отработана хотя бы минута — записать сессию. В строгой фазе это «Сдаться» */
export function stop() {
  const s = g();
  if (isStrictWork(s)) return giveUp();
  const now = Date.now();
  if (s.mode === 'stopwatch') {
    const r = s.sessionStart != null ? recordWork(s, Math.floor(elapsedMs(s, now) / 60000), now, false) : null;
    if (s.sessionStart != null && elapsedMs(s, now) >= 15 * 60000) cheer();
    put({ running: false, startedAt: null, acc: 0, sessionStart: null, now });
    reveal(r);
    return;
  }
  const grown = s.phase === 'work' && s.sessionStart != null ? recordWork(s, Math.floor((s.total - remainingMs(s, now)) / 60000), now, false) : null;
  put({
    running: false,
    endAt: null,
    remaining: null,
    sessionStart: null,
    strict: false,
    phase: 'work',
    total: phaseMs('work'),
    completedPomos: s.phase === 'long' ? 0 : s.completedPomos,
    now,
  });
  cancelNative();
  reveal(grown);
}

/** Перейти к следующей фазе */
export function skip() {
  const s = g();
  if (s.mode !== 'pomo' || isStrictWork(s)) return;
  const now = Date.now();
  cancelNative();
  if (s.phase === 'work') {
    if (s.sessionStart != null) recordWork(s, Math.floor((s.total - remainingMs(s, now)) / 60000), now, false);
    enterPhase('short', pomoPrefs().autoNext && isFocusActive(s), now);
  } else {
    if (s.phase === 'long') put({ completedPomos: 0 });
    enterPhase('work', false, now);
  }
}

export function setTask(id: string | undefined) {
  put({ taskId: id });
}

export function setMode(m: FocusMode) {
  if (g().mode === m) return;
  // смена режима — не повод для полноэкранного поздравления (спасаемая «Щитом» сессия запишется)
  if (isFocusActive(g())) stop();
  dropResult();
  put({ mode: m, phase: 'work', total: phaseMs('work'), remaining: null, endAt: null, acc: 0, startedAt: null, strict: false });
}

/** Снять строгость, не трогая таймер: вышли из аккаунта — полноэкранный режим закрыт экраном входа */
export function relaxStrict() {
  if (isStrictWork(g())) put({ strict: false });
}

export function setStrictOn(on: boolean) {
  put({ strictOn: on });
}
/** Тип планеты для следующих сессий; undefined — «Случайная» */
export function setPick(id: string | undefined) {
  put({ pick: id });
}
/** Свернуть или снова открыть полноэкранный режим (строгий свернуть нельзя) */
export function setSmall(small: boolean) {
  if (!isStrictWork(g())) put({ small });
}

export function setNoise(n: NoiseKind) {
  put(n === 'none' ? { noise: n } : { noise: n, lastNoise: n });
}
/** Кнопка «Звук»: выключить или вернуть последний выбранный (по умолчанию — дождь) */
export function toggleNoise() {
  const s = g();
  setNoise(s.noise === 'none' ? (s.lastNoise ?? 'rain') : 'none');
}
export function setVolume(v: number) {
  put({ volume: Math.min(1, Math.max(0, v)) });
}

function enterPhase(phase: FocusPhase, autoStart: boolean, base: number) {
  const total = phaseMs(phase);
  const off = { strict: false, forgiven: undefined, graceAt: undefined };
  if (autoStart) {
    const now = Date.now();
    // следующая рабочая фаза запустилась сама: строгая, только если человек перед экраном
    const strict = phase === 'work' && onScreen() && strictWanted();
    if (strict) armStrict(now);
    // прошлый итог уступает место новой сессии
    if (phase === 'work') dropResult();
    put({ ...off, phase, total, running: true, endAt: base + total, remaining: null, sessionStart: base, now, strict, ...(phase === 'work' ? { planet: choosePlanet(base) } : {}) });
    scheduleNative();
  } else {
    put({ ...off, phase, total, running: false, endAt: null, remaining: null, sessionStart: null, now: Date.now() });
  }
}

/** Фаза закончилась */
function finishPhase(s: FocusState, now: number) {
  const endAt = s.endAt ?? now;
  const late = now - endAt;
  const prefs = pomoPrefs();
  let next: FocusPhase;
  let grown: FocusResult | null = null;
  if (s.phase === 'work') {
    grown = recordWork(s, Math.round(s.total / 60000), endAt, true);
    const n = s.completedPomos + 1;
    next = n % Math.max(1, prefs.longEvery) === 0 ? 'long' : 'short';
    put({ completedPomos: n });
  } else {
    next = 'work';
    if (s.phase === 'long') put({ completedPomos: 0 });
  }
  // сигнал — только если фаза закончилась только что, а не пока приложение было закрыто
  if (late < 120000) {
    playChime();
    try {
      navigator.vibrate?.([200, 100, 200, 100, 300]);
    } catch {
      /* нет вибрации */
    }
    if (s.phase === 'work') cheer();
    if (!isNative()) {
      if (s.phase === 'work') webNotify(t('Помодоро завершён'), t('Время отдохнуть'));
      else webNotify(t('Перерыв окончен'), t('Пора вернуться к фокусу'));
    }
  }
  // после долгого отсутствия следующий этап сам не запускаем
  enterPhase(next, prefs.autoNext && late < 600000, late < 5000 ? endAt : now);
  // закончилась давно, пока приложение было закрыто, — планета уже в галактике, без экрана (кроме спасённой «Щитом»)
  if (late < RESULT_TTL || s.forgiven != null) reveal(grown);
}

/** Сколько оставалось в этой строгой фазе на прошлой секунде (перевод часов назад не продлевает её) */
let steady = { start: 0, left: 0 };

/** Итог живёт столько: дальше поздравлять или спасать «Щитом» поздно */
const RESULT_TTL = 6 * 3600000;

function tick() {
  const s = g();
  if (!s.running) return;
  const now = Date.now();
  // строгая фаза: сначала — не уходил ли человек, и только потом «засчитано»
  if (isStrictWork(s)) {
    if (booting || !gate.tick(now, onScreen())) return put({ now });
    const endAt = steadyEnd(s.endAt!, steady.start === s.sessionStart ? Math.min(steady.left, s.total) : s.total, now);
    steady = { start: s.sessionStart!, left: (endAt ?? s.endAt!) - now };
    if (endAt != null) {
      put({ endAt, now });
      return scheduleNative();
    }
  }
  if (s.mode === 'pomo' && s.endAt != null && now >= s.endAt) {
    // настройки помодоро ещё не загружены — подождать
    if (!useTasks.getState().data) {
      void ensureTasks().catch(() => {});
      put({ now });
      return;
    }
    finishPhase(s, now);
  }
  else put({ now });
}

let ticker: ReturnType<typeof setInterval> | null = null;
function ensureTicker() {
  if (ticker) return;
  ticker = setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!onScreen()) return gate.hide();
    gate.show(Date.now());
    tick();
  });
  window.addEventListener('focus', tick);
}

/** Запустить проверку таймера (вызывается при старте приложения) */
// ---------- Экран не гаснет, пока идёт фокус ----------

type WakeLock = { release(): Promise<void>; addEventListener(t: 'release', f: () => void): void };
let wake: WakeLock | null = null;
let wakeWanted = false;

async function acquireWake() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLock> } };
  if (wake || !nav.wakeLock || document.visibilityState !== 'visible') return;
  try {
    const w = await nav.wakeLock.request('screen');
    if (!wakeWanted) return void w.release().catch(() => {});
    wake = w;
    w.addEventListener('release', () => {
      if (wake === w) wake = null;
    });
  } catch {
    /* не поддерживается или запрещено (экономия батареи) — не страшно */
  }
}

/** Таймер идёт — держать экран включённым; пауза или стоп — отпустить */
function syncWake() {
  const want = g().running;
  if (want === wakeWanted) return;
  wakeWanted = want;
  if (want) void acquireWake();
  else if (wake) {
    const w = wake;
    wake = null;
    void w.release().catch(() => {});
  }
}

let wakeInit = false;
function initWake() {
  if (wakeInit || typeof document === 'undefined') return;
  wakeInit = true;
  useFocus.subscribe(syncWake);
  // система отпускает блокировку, когда приложение уходит в фон — взять снова при возврате
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeWanted) void acquireWake();
  });
  syncWake();
}

let inited = false;
export function initFocusTimer() {
  if (inited) return;
  inited = true;
  initWake();
  // сначала — самое новое состояние, потом таймер и охрана
  if (isNative()) void readCopy().then(applyCopy).then(boot);
  else boot();
}

function boot() {
  ensureTicker();
  const r = g().result;
  if (r && Math.abs(Date.now() - r.shownAt) > RESULT_TTL) dropResult();
  // охрана нужна и без сессии: снять то, что осталось от прошлого запуска
  if (guardCaps().leave || booting) void startGuard();
  void ensureTasks()
    .catch(() => {})
    .then(tick);
  // после перезагрузки страницы на вебе — обновить уведомление на телефоне
  if (g().running && g().mode === 'pomo') scheduleNative();
}

// ---------- Уведомления ----------

// объект плагина Capacitor нельзя возвращать из Promise (он «thenable») — возвращаем модуль целиком
const LN = () => import('@capacitor/local-notifications');
let nativeQueue: Promise<void> = Promise.resolve();
const nativeOp = (fn: () => Promise<void>) => {
  if (!isNative()) return;
  nativeQueue = nativeQueue.then(fn).catch(() => {});
};

let permAsked = false;
function askPermission() {
  if (permAsked) return;
  permAsked = true;
  if (isNative()) {
    nativeOp(async () => {
      const { LocalNotifications: L } = await LN();
      const p = await L.checkPermissions();
      if (p.display !== 'granted' && p.display !== 'denied') await L.requestPermissions();
    });
  } else if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    void Notification.requestPermission().catch(() => {});
  }
}

/** Вернуть уведомление «Помодоро завершён» (его могла снять кнопка с экрана блокировки) */
export const rescheduleNative = () => scheduleNative();

function scheduleNative() {
  nativeOp(async () => {
    const s = g();
    if (!s.running || s.endAt == null || s.mode !== 'pomo' || s.endAt <= Date.now()) return;
    const { LocalNotifications: L } = await LN();
    await L.cancel({ notifications: [{ id: NID }] }).catch(() => {});
    const work = s.phase === 'work';
    // без разрешения на точные будильники плагин открыл бы системные настройки — тогда «почти точно»
    const exact = await L.checkExactNotificationSetting().then((r) => r.exact_alarm === 'granted').catch(() => false);
    await L.schedule({
      notifications: [
        {
          id: NID,
          title: work ? t('Помодоро завершён') : t('Перерыв окончен'),
          body: work ? t('Время отдохнуть') : t('Пора вернуться к фокусу'),
          schedule: { at: new Date(s.endAt), allowWhileIdle: true },
          isExactNotification: exact,
          channelId: 'sm-reminders',
        },
      ],
    });
  });
}

function cancelNative() {
  nativeOp(async () => {
    const { LocalNotifications: L } = await LN();
    await L.cancel({ notifications: [{ id: NID }] });
  });
}

function webNotify(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, tag: 'sm-focus' });
  } catch {
    // Chrome на Android: только через service worker
    void navigator.serviceWorker?.getRegistration().then((r) => r?.showNotification(title, { body, tag: 'sm-focus' }));
  }
}

// ---------- Звук ----------

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/** Мягкий колокольчик: восходящее арпеджио с обертонами */
export function playChime() {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + 0.05;
  const notes = [659.25, 830.61, 987.77, 1318.51];
  const partials = [
    [1, 0.2],
    [2, 0.05],
    [3.01, 0.02],
  ] as const;
  notes.forEach((f, i) => {
    const t = t0 + i * 0.17;
    for (const [mult, amp] of partials) {
      const o = a.createOscillator();
      const gn = a.createGain();
      o.type = 'sine';
      o.frequency.value = f * mult;
      gn.gain.setValueAtTime(0.0001, t);
      gn.gain.exponentialRampToValueAtTime(amp, t + 0.015);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      o.connect(gn).connect(a.destination);
      o.start(t);
      o.stop(t + 2);
    }
  });
}

const buffers: Partial<Record<NoiseKind, AudioBuffer>> = {};

/** Шум в буфере с плавной склейкой концов (без щелчка при повторе) */
function makeNoise(a: AudioContext, kind: NoiseKind): AudioBuffer {
  const sr = a.sampleRate;
  const len = Math.floor(sr * 8);
  const fade = Math.floor(sr * 0.5);
  const buf = a.createBuffer(2, len, sr);
  const raw = new Float32Array(len + fade);
  for (let ch = 0; ch < 2; ch++) {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, brown = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      // розовый шум (фильтр Пола Келлета)
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      brown = (brown + 0.02 * w) / 1.02;
      raw[i] = kind === 'white' ? w * 0.3 : kind === 'pink' ? pink : kind === 'brown' ? brown * 3.2 : pink * 0.8 + brown * 1.2;
    }
    if (kind === 'rain') {
      // капли: короткие затухающие щелчки разной силы
      const drops = Math.floor((raw.length / sr) * 45);
      for (let k = 0; k < drops; k++) {
        const pos = Math.floor(Math.random() * raw.length);
        const amp = 0.08 + Math.random() * 0.35;
        const dur = Math.floor(sr * (0.003 + Math.random() * 0.01));
        let prev = 0;
        for (let j = 0; j < dur && pos + j < raw.length; j++) {
          const n = Math.random() * 2 - 1;
          raw[pos + j] += (n - prev) * amp * Math.exp(-j / (dur / 4));
          prev = n;
        }
      }
    }
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = raw[i];
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[i] = raw[i] * k + raw[len + i] * (1 - k);
    }
  }
  return buf;
}

let noiseSrc: AudioBufferSourceNode | null = null;
let noiseGain: GainNode | null = null;
let noisePlaying: NoiseKind = 'none';
const gainOf = (v: number) => v * v * 0.9;

function stopNoise() {
  if (noiseSrc && noiseGain && ctx) {
    const t = ctx.currentTime;
    noiseGain.gain.cancelScheduledValues(t);
    noiseGain.gain.setValueAtTime(noiseGain.gain.value, t);
    noiseGain.gain.linearRampToValueAtTime(0, t + 0.3);
    try {
      noiseSrc.stop(t + 0.35);
    } catch {
      /* уже остановлен */
    }
  }
  noiseSrc = null;
  noiseGain = null;
  noisePlaying = 'none';
}

/** Шум звучит только пока таймер идёт */
function syncNoise() {
  const s = g();
  const want: NoiseKind = s.running ? s.noise : 'none';
  if (want === noisePlaying) {
    if (noiseGain && ctx) noiseGain.gain.setTargetAtTime(gainOf(s.volume), ctx.currentTime, 0.05);
    return;
  }
  stopNoise();
  if (want === 'none') return;
  const a = audio();
  if (!a) return;
  const buf = (buffers[want] ??= makeNoise(a, want));
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const gn = a.createGain();
  gn.gain.setValueAtTime(0, a.currentTime);
  gn.gain.linearRampToValueAtTime(gainOf(s.volume), a.currentTime + 0.8);
  let node: AudioNode = src;
  if (want === 'rain') {
    const hp = a.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 300;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5500;
    node = src.connect(hp).connect(lp);
  }
  node.connect(gn).connect(a.destination);
  src.start();
  noiseSrc = src;
  noiseGain = gn;
  noisePlaying = want;
}

