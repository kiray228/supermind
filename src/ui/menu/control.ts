/**
 * Поведение всплывающего меню (DOM, без React): место у кнопки, рост из неё и уход обратно, реестр, клавиатура,
 * выбор ведением пальца («нажал — провёл — отпустил»). Разметку рисует Menu.tsx.
 */
import type { RefObject } from 'react';
import { hapticSelection } from '../haptics';
import { isTextField, viewport } from '../keyboard';
import { motionLevel, track } from '../motion/motion';
import { focusQuiet } from '../overlay/modality';
import { backdropPress } from '../overlay/press';
import { isTopLayer, openLayer } from '../overlay/stack';
import { placeMenu, type Box, type PlaceOpts } from './place';

/** кнопка (ref или элемент), её прямоугольник или точка нажатия */
export type MenuAnchor = RefObject<HTMLElement | null> | HTMLElement | Box | { x: number; y: number } | null | undefined;

export interface MenuConfig extends PlaceOpts {
  anchor?: MenuAnchor;
  onClose: () => void;
  /** курсор остаётся в поле: меню не забирает фокус (подсказки при вводе, меню редактора) */
  keepFocus?: boolean;
  /** на телефоне: auto — лист, если пунктов много или меню не помещается */
  sheet?: 'auto' | 'never' | 'always';
}

/** Пункты меню (роль ставит Menu.tsx и прямым кнопкам-детям) */
export const ITEM = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';
/** Больше пунктов — на телефоне лист снизу */
const SHEET_ITEMS = 9;
/** Палец сдвинулся дальше — это уже ведение, а не касание, px */
const SLOP = 8;
/** Хвост удержания: столько после нажатия ещё может прийти contextmenu от него, мс */
const HOLD_TAIL_MS = 1500;
/** Родитель не убрал меню за это время — значит, закрыть не дал, мс */
const REFUSED_MS = 350;

// ---------- последнее нажатие: откуда растёт меню без кнопки и открылось ли оно под пальцем ----------

interface Press {
  id: number;
  x: number;
  y: number;
  at: number;
  touch: boolean;
  down: boolean;
}
let press: Press | null = null;
/** последнее действие — клавиша: тогда фокус сразу на первый пункт */
let keyed = false;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary) return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), touch: e.pointerType !== 'mouse', down: true };
      keyed = false;
    },
    true,
  );
  const up = (e: PointerEvent) => {
    if (press?.id === e.pointerId) press.down = false;
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('keydown', (e) => void (keyed = !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)), true);
}

/** Недавнее нажатие — точка для меню без кнопки (долгое нажатие, правая кнопка) */
export const recentPress = (ms = 1500) => (press && performance.now() - press.at < ms ? press : null);

// ---------- видимая часть экрана ----------

let probe: HTMLElement | null = null;
/** Вырез сверху и полоска снизу: env() в стилях JS не читает, меряем пробником */
function safeInsets() {
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;height:var(--safe-top,0px);padding-bottom:var(--safe-bottom,0px)';
  }
  if (!probe.isConnected) document.body.append(probe);
  const s = getComputedStyle(probe);
  return { top: parseFloat(s.height) || 0, bottom: parseFloat(s.paddingBottom) || 0 };
}

/** Где меню видно целиком: ниже выреза, выше клавиатуры (iPhone — по visualViewport) и полоски «домой» */
function viewBox(): Box {
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const height = vv?.height ?? innerHeight;
  const safe = safeInsets();
  const kb = viewport.kb > 0 || document.documentElement.hasAttribute('data-kb');
  return { left: 8, right: innerWidth - 8, top: top + safe.top + 8, bottom: top + height - (kb ? 8 : Math.max(8, safe.bottom)) };
}

function anchorBox(a: MenuAnchor): Box | null {
  const el = a && 'current' in a ? a.current : a;
  if (el instanceof Element) {
    if (!el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  if (el && 'right' in el) return { left: el.left, top: el.top, right: el.right, bottom: el.bottom };
  const p = el ?? recentPress();
  return p ? { left: p.x, right: p.x, top: p.y, bottom: p.y } : null;
}
export const anchorElement = (a: MenuAnchor): HTMLElement | null => {
  const el = a && 'current' in a ? a.current : a;
  return el instanceof HTMLElement ? el : null;
};

const media = (q: string) => window.matchMedia(q).matches;
const enabled = (el: Element) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';

/** Прямые кнопки-дети списка (старые меню) — тоже пункты: стрелки, ведение и закрытие по выбору */
export function markItems(list: HTMLElement | null) {
  list?.querySelectorAll(':scope > button:not([role]), :scope > .mn-row > button:not([role])').forEach((el) => el.setAttribute('role', 'menuitem'));
}

/** Стрелки, Home/End и первая буква — по пунктам списка. true — клавиша обработана */
export function moveFocus(list: HTMLElement, e: KeyboardEvent): boolean {
  const items = [...list.querySelectorAll<HTMLElement>(ITEM)].filter(enabled);
  if (!items.length) return false;
  const i = items.indexOf(document.activeElement as HTMLElement);
  const n = items.length;
  const row = i >= 0 && !!items[i].closest('.mn-row');
  const next: Record<string, number> = { ArrowDown: (i + 1) % n, ArrowUp: i <= 0 ? n - 1 : i - 1, Home: 0, End: n - 1 };
  if (row) Object.assign(next, { ArrowRight: (i + 1) % n, ArrowLeft: i <= 0 ? n - 1 : i - 1 });
  let to = next[e.key];
  if (to === undefined && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const ch = e.key.toLocaleLowerCase();
    const order = [...items.slice(i + 1), ...items.slice(0, i + 1)];
    const hit = order.find((el) => el.textContent?.trim().toLocaleLowerCase().startsWith(ch));
    to = hit ? items.indexOf(hit) : -1;
  }
  if (to === undefined || to < 0) return false;
  items[to].focus({ preventScroll: false });
  return true;
}

// ---------- меню ----------

export function createMenu(root: HTMLElement, order: number, opener: Element | null, config: () => MenuConfig) {
  const panel = root.querySelector<HTMLElement>('.mn-panel')!;
  const list = root.querySelector<HTMLElement>('.mn-list')!;
  const dim = root.querySelector<HTMLElement>('.mn-dim');
  /** у панели точка роста своя (кнопка): масштаб .92 → 1 от неё */
  const grow = track({ p: 0 }, [{ el: panel, css: (v) => ({ transform: v.p === 1 ? 'none' : `scale(${0.92 + 0.08 * v.p})` }) }], { p: 0.002 });

  let unlist: (() => void) | null = null;
  let entered = false;
  let closed = false;
  let openedAt = 0;
  let leaving: Promise<unknown> | null = null;
  let fits = true;

  // ---------- место ----------

  const place = () => {
    const c = config();
    panel.style.maxHeight = 'none';
    const size = { w: panel.offsetWidth, h: panel.scrollHeight };
    const view = viewBox();
    const a = anchorBox(c.anchor) ?? { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
    const p = placeMenu(a, size, view, c);
    Object.assign(panel.style, { left: `${p.left}px`, top: `${p.top}px`, maxHeight: `${p.maxHeight}px`, transformOrigin: `${p.ox}px ${p.oy}px` });
    panel.dataset.side = p.side;
    panel.toggleAttribute('data-scroll', !p.fits);
    fits = p.fits;
  };

  /** На телефоне вместо меню — лист: пунктов много или не поместилось. Поле с курсором не трогаем — клавиатура уйдёт */
  const wantsSheet = () => {
    const c = config();
    if (c.sheet === 'always') return true;
    if (c.sheet === 'never' || !media('(max-width: 640px)')) return false;
    if (c.keepFocus && isTextField(document.activeElement)) return false;
    // ряд коротких пунктов — одна строка
    const rows = list.querySelectorAll('.mn-row').length;
    const lone = [...list.querySelectorAll(ITEM)].filter((el) => !el.closest('.mn-row')).length;
    return lone + rows > SHEET_ITEMS || !fits;
  };

  // ---------- вход и уход ----------

  const fade = (el: HTMLElement | null, from: number, ms: number, delay = 0) =>
    el?.animate([{ opacity: from }, { opacity: 1 - from }], { duration: ms, delay, easing: 'linear', fill: from ? 'forwards' : 'backwards' });

  const enter = () => {
    if (entered) return;
    entered = true;
    if (!panel.animate) return;
    fade(dim, 0, 180);
    if (motionLevel() === 'reduced') return void fade(panel, 0, 150);
    grow.set({ p: 0 });
    void grow.go({ p: 1 }, 'pop');
    // плашка непрозрачна уже к 60 мс (линейно, кадр может прийти позже), текст проявляется после 40 мс за 80 мс — рост виден, а не призрак
    fade(panel, 0, 55);
    fade(list, 0, 80, 40);
  };

  /** Уход к кнопке (зовёт host, когда React убрал меню) */
  const leave = (): Promise<unknown> | undefined => {
    if (!entered || !panel.animate) return undefined;
    if (leaving) return leaving;
    stopCarry();
    fade(dim, 1, 150);
    if (motionLevel() === 'reduced') return (leaving = fade(panel, 1, 120)?.finished ?? Promise.resolve());
    // уход короче входа: пружина тянет к кнопке, плашка гаснет к 140 мс — дальше хвост пружины не виден
    fade(list, 1, 70);
    void grow.go({ p: 0 }, 'pop');
    return (leaving = fade(panel, 1, 120, 20)?.finished ?? Promise.resolve());
  };

  // ---------- фокус ----------

  const keepsField = () => !!config().keepFocus || isTextField(opener);
  const focusIn = () => {
    if (keepsField()) return;
    const first = keyed ? [...list.querySelectorAll<HTMLElement>(ITEM)].find(enabled) : null;
    if (first) first.focus({ preventScroll: true });
    else focusQuiet(panel);
  };
  /** Фокус обратно на кнопку, если он остался в меню или потерялся */
  const giveBack = () => {
    const now = document.activeElement;
    if (now && now !== document.body && !root.contains(now)) return;
    const to = (opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : null) ?? anchorElement(config().anchor);
    focusQuiet(to);
  };

  // ---------- закрытие ----------

  const list_ = () => {
    unlist?.();
    unlist = openLayer({ el: root, kind: 'menu', order, opener, close: () => close() });
  };
  const close = () => {
    if (closed) return;
    closed = true;
    unlist?.();
    unlist = null;
    giveBack();
    config().onClose();
    setTimeout(() => {
      // родитель оставил меню на экране — оно снова открыто
      if (!root.isConnected || root.classList.contains('is-leaving')) return;
      closed = false;
      list_();
    }, REFUSED_MS);
  };

  // ---------- выбор ведением ----------

  let carry: { id: number; x: number; y: number; moved: boolean; from: Element | null; touch: boolean } | null = null;
  let hot: Element | null = null;
  const itemAt = (x: number, y: number) => {
    const it = document.elementFromPoint(x, y)?.closest(ITEM);
    return it && list.contains(it) && enabled(it) ? it : null;
  };
  const mark = (it: Element | null) => {
    if (it === hot) return;
    hot?.removeAttribute('data-hot');
    hot = it;
    hot?.setAttribute('data-hot', '');
    if (it && carry?.touch) hapticSelection();
  };
  const onMove = (e: PointerEvent) => {
    if (!carry || e.pointerId !== carry.id) return;
    if (!carry.moved && Math.hypot(e.clientX - carry.x, e.clientY - carry.y) < SLOP) return;
    carry.moved = true;
    mark(itemAt(e.clientX, e.clientY));
  };
  const onUp = (e: PointerEvent) => {
    if (!carry || e.pointerId !== carry.id) return;
    const c = carry;
    const it = c.moved && e.type === 'pointerup' ? itemAt(e.clientX, e.clientY) : null;
    stopCarry();
    // отпустили на том же пункте, где нажали, — обычный click сделает своё
    if (!it || it === c.from) return;
    swallowClick();
    (it as HTMLElement).click();
  };
  /** Свой click уже нажал пункт — настоящий click этого касания пункты не нажимает */
  const swallowClick = () => {
    const eat = (e: MouseEvent) => {
      if (e.isTrusted && e.target instanceof Element && list.contains(e.target)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('click', eat, true);
    setTimeout(() => window.removeEventListener('click', eat, true), 400);
  };
  /** Пока палец ведёт по меню, страница под ним не прокручивается */
  const still = (e: TouchEvent) => carry?.moved && e.cancelable && e.preventDefault();
  const startCarry = (p: { id: number; x: number; y: number; touch: boolean }, from: Element | null) => {
    stopCarry();
    carry = { ...p, moved: false, from };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('touchmove', still, { capture: true, passive: false });
  };
  function stopCarry() {
    carry = null;
    mark(null);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('touchmove', still, true);
  }
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || !panel.contains(e.target as Node)) return;
    startCarry({ id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' }, (e.target as Element).closest(ITEM));
  };

  // ---------- клавиши и нажатия ----------

  const onKey = (e: KeyboardEvent) => {
    if (!isTopLayer(root) || keepsField() || !root.contains(document.activeElement)) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      return close();
    }
    if (moveFocus(list, e)) e.preventDefault();
  };
  /** Пункт выбран: фокус заранее на кнопку — окно, открытое пунктом, вернёт его туда же */
  const onPick = (e: MouseEvent) => {
    if ((e.target as Element).closest?.(ITEM) && root.contains(document.activeElement)) giveBack();
  };
  // курсор остаётся в поле: нажатие по меню его не забирает
  const hold = (e: Event) => keepsField() && e.preventDefault();
  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    // Android присылает contextmenu того же удержания, которым меню открыли: палец ещё на экране, а под ним уже фон меню (№30)
    if (press?.touch && (press.down || performance.now() - press.at < HOLD_TAIL_MS) && press.at < openedAt) return;
    if (e.target === root || (dim && e.target === dim)) close();
  };

  const relayout = () => !closed && place();

  /** Меню на экране. Возвращает «отключить» (React может вызвать дважды) */
  const open = () => {
    closed = false;
    openedAt = performance.now();
    list_();
    enter();
    const offBack = backdropPress(root, close);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('mousedown', hold);
    root.addEventListener('contextmenu', onContext);
    panel.addEventListener('click', onPick, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', relayout);
    window.visualViewport?.addEventListener('resize', relayout);
    focusIn();
    // открылось удержанием — тот же палец может провести к пункту и отпустить
    if (press?.down) startCarry(press, null);
    return () => {
      offBack();
      stopCarry();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('mousedown', hold);
      root.removeEventListener('contextmenu', onContext);
      panel.removeEventListener('click', onPick, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', relayout);
      window.visualViewport?.removeEventListener('resize', relayout);
      unlist?.();
      unlist = null;
      // закрыли не через меню (родитель убрал его сам) — фокус тоже возвращается; StrictMode открыл снова — нет
      queueMicrotask(() => !unlist && giveBack());
    };
  };

  return { place, wantsSheet, open, close, leave, relayout };
}
export type MenuControl = ReturnType<typeof createMenu>;
