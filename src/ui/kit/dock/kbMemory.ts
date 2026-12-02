/**
 * Высота экранной клавиатуры для поля инструмента (design-final §5). Поле под доком занимает место клавиатуры,
 * поэтому её высоту запоминаем, пока курсор в поле, и держим после blur до возврата фокуса — иначе панель прыгнет.
 * iPhone: страница прежняя, клавиатура закрывает её снизу (over, как --kb в src/platform.ts);
 * Android: короче сама страница (shrink). «Остаток» ~24 px после скрытия на iOS 26 отсекает keyboardArea.
 */
import { isTextField, keyboardArea, viewport } from '../../keyboard.ts';

/** Поле не ниже этого: лента времени помещается без прокрутки; месяц со строкой (348) — с докруткой нижнего ряда */
export const FIELD_MIN = 318;
/** Компьютер: клавиатуры нет, поле — по самой высокой странице (строка + месяц в 6 рядов). Колесо над месяцем листает
 *  месяцы, поэтому докрутить нижний ряд колесом нельзя — он должен быть виден сразу */
export const FIELD_DESK = 348;
/** Ниже — не клавиатура (панель подсказок, плавающая клавиатура iPad) */
const KB_REAL = 120;
/** Столько ждём клавиатуру после фокуса в касании, мс */
const EXPECT_MS = 1000;
const STORE = 'sm-kb-h';

export interface KbState {
  /** клавиатура на экране */
  open: boolean;
  /** сколько она закрывает снизу поверх страницы (iPhone, Chrome с resizes-visual) */
  over: number;
  /** насколько страница короче обычной (Android сжимает её саму) */
  shrink: number;
  /** запомненная высота клавиатуры; 0 — ещё не видели */
  mem: number;
  /** фокус поставлен — клавиатура вот-вот поднимется */
  expect: boolean;
}

export interface FieldInput extends KbState {
  /** открыта страница (не клавиатура) */
  page: boolean;
  /** компьютер: клавиатуры нет, поле раскрывается под доком */
  desk: boolean;
  /** высота, если клавиатуру ещё не видели */
  guess: number;
}

/**
 * Высота поля под доком. h — сколько видно сейчас (панель стоит низом у края страницы), full — высота страницы поля,
 * safe — добавить нижний отступ экрана (клавиатуры нет и не ждём).
 * Верх панели не двигается: на Android поле короче ровно на столько, насколько сжата страница.
 */
export function fieldHeight(s: FieldInput): { h: number; full: number; safe: boolean } {
  if (s.desk) return { h: s.page ? FIELD_DESK : 0, full: FIELD_DESK, safe: false };
  const kb = s.mem || s.guess;
  const full = Math.max(kb, FIELD_MIN);
  if (s.page) return { h: Math.max(0, full - s.shrink), full, safe: false };
  if (s.open) return { h: s.over, full, safe: false };
  if (s.expect) return { h: Math.max(0, kb - s.shrink), full, safe: false };
  return { h: 0, full, safe: true };
}

/** Высота клавиатуры по замеру; null — замер не годится для памяти (нет фокуса, закрыта, остаток) */
export function measuredKb(s: Pick<KbState, 'open' | 'over' | 'shrink'>, typing: boolean): number | null {
  const k = Math.round(s.over + s.shrink);
  return typing && s.open && k >= KB_REAL ? k : null;
}

/** Клавиатуры не видели — примерно как у iPhone: 40 % высоты экрана */
export const guessKb = (screenH: number) => Math.round(screenH * 0.4);

// ================= замер на странице =================

let state: KbState = { open: false, over: 0, shrink: 0, mem: 0, expect: false };
const subs = new Set<() => void>();
let started = false;
let full = 0;
let width = 0;
let expectTimer: ReturnType<typeof setTimeout> | undefined;

const portrait = () => innerHeight >= innerWidth;
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function stored(): number {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>;
    return Number(v[portrait() ? 'p' : 'l']) || 0;
  } catch {
    return 0;
  }
}
function store(h: number) {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>;
    v[portrait() ? 'p' : 'l'] = h;
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    /* хранилище недоступно — помним до перезапуска */
  }
}

function set(next: KbState) {
  if (next.open === state.open && next.over === state.over && next.shrink === state.shrink && next.mem === state.mem && next.expect === state.expect) return;
  state = next;
  subs.forEach((f) => f());
}

function measure() {
  const vv = window.visualViewport;
  const turned = innerWidth !== width;
  // наибольшая высота при этой ширине — без клавиатуры; platform.ts считает так же, с запуска приложения и раньше нас
  full = Math.max(turned ? 0 : full, innerHeight, viewport.full);
  width = innerWidth;
  const typing = isTextField(document.activeElement);
  const a = vv
    ? keyboardArea({ inner: innerHeight, full, height: vv.height, top: vv.offsetTop, scale: vv.scale, typing })
    : { kb: 0, open: false };
  const over = Math.round(a.kb);
  const shrink = coarse() ? Math.max(0, Math.round(full - innerHeight)) : 0;
  let mem = turned ? stored() : state.mem || stored();
  const k = measuredKb({ open: a.open, over, shrink }, typing);
  if (k !== null && k !== mem) {
    mem = k;
    store(k);
  }
  set({ open: a.open, over, shrink, mem, expect: state.expect && !a.open });
}

function expectSoon() {
  if (!coarse()) return;
  clearTimeout(expectTimer);
  expectTimer = setTimeout(() => set({ ...state, expect: false }), EXPECT_MS);
  if (!state.open) set({ ...state, expect: true });
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const vv = window.visualViewport;
  const soon = () => {
    measure();
    requestAnimationFrame(measure);
  };
  vv?.addEventListener('resize', soon);
  vv?.addEventListener('scroll', measure);
  addEventListener('resize', soon);
  document.addEventListener('focusin', (e) => {
    if (isTextField(e.target as Element)) expectSoon();
    measure();
  });
  // iOS после скрытия клавиатуры иногда молчит — перепроверить
  document.addEventListener('focusout', () => setTimeout(measure, 400));
  measure();
}

/** Подписка на изменения (первая подписка начинает следить за экраном) */
export function subscribeKb(fn: () => void): () => void {
  start();
  subs.add(fn);
  return () => void subs.delete(fn);
}
export const kbState = (): KbState => {
  start();
  return state;
};

/**
 * Вернуть клавиатуру: курсор в поле. Звать СИНХРОННО в обработчике касания —
 * иначе iPhone не поднимет клавиатуру. Поле до её подъёма держит запомненную высоту.
 */
export function focusKeyboard(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.focus({ preventScroll: true });
  expectSoon();
}

/**
 * Убрать клавиатуру, если курсор в поле внутри root (переход к странице поля). На компьютере фокус остаётся.
 * Фокус уходит на `to` (нажатая кнопка дока), а не в body: читалка экрана остаётся на месте.
 */
export function releaseKeyboard(root: Element | null, to?: HTMLElement | null) {
  const a = document.activeElement;
  if (!coarse() || !isTextField(a) || (root && !root.contains(a))) return;
  clearTimeout(expectTimer);
  if (state.expect) set({ ...state, expect: false });
  to?.focus({ preventScroll: true });
  if (document.activeElement === a) a.blur();
}
