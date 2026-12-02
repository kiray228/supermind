/**
 * Нажатия мимо окон и меню. Правило одно: нажатие, которое закрыло слой, больше ничего не нажимает.
 * Новые окна закрываются по click на затемнении — backdropPress(). Старые — уже по pointerdown, и click того же касания
 * достался бы тому, что под ними: задача отмечалась или открывалась чужая. Его глотает installPressGuard().
 */
import { OLD_LAYERS, watchLayers } from './stack';

/** Что закрывается уже по pointerdown: старые окна и меню, в том числе без своего щита */
const POPS = `${OLD_LAYERS}, .nt-graph-panel-shield, .gl-celebrate`;
/** Что приходит вслед за pointerdown: mousedown ставит фокус, contextmenu открывает меню строки под пальцем */
const FOLLOW = ['mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'] as const;
/** Сколько ждать click после отпускания, мс */
const CLICK_MS = 700;
/** Второе нажатие двойного — не отдельное действие: позже этого (мс) и дальше этого (px) оно уже самостоятельное */
const DOUBLE_MS = 300;
const DOUBLE_PX = 24;

/** Помнит, что было открыто в начале нажатия и закрылся ли от него слой. Без DOM — проверяется тестом */
export function pressMemory<T>(isOpen: (pop: T) => boolean) {
  let pops: T[] = [];
  let at = { x: 0, y: 0 };
  /** до этого времени продолжение нажатия ещё может прийти */
  let until = -Infinity;
  let closedAt = -Infinity;
  let skip = false;
  return {
    /** Нажали. open — что открыто сейчас. true — это второе нажатие двойного, первым закрыли слой: оно не считается */
    down(now: number, x: number, y: number, open: T[]): boolean {
      skip = now - closedAt < DOUBLE_MS && Math.hypot(x - at.x, y - at.y) < DOUBLE_PX;
      at = { x, y };
      pops = open;
      until = Infinity;
      return skip;
    },
    up(now: number) {
      until = now + CLICK_MS;
    },
    /** нажатия не вышло: началась прокрутка */
    cancel() {
      pops = [];
      until = -Infinity;
    },
    /** слой закрылся; Escape и «назад» не в счёт — только закрытие нажатием */
    closed(now: number) {
      if (now <= until) closedAt = now;
    },
    /** Продолжение нажатия, которое не считается или уже закрыло слой. click — последнее, что приходит от нажатия */
    eats(type: string, now: number): boolean {
      const hit = skip || (now <= until && pops.some((p) => !isOpen(p)));
      if (type === 'click') pops = [];
      return hit;
    },
  };
}

let installed = false;
/** Один раз при запуске */
export function installPressGuard() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const press = pressMemory<Element>((el) => el.isConnected && el.matches(POPS));
  const swallow = (e: Event) => {
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  };
  watchLayers((event) => event === 'close' && press.closed(performance.now()));

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isTrusted || !e.isPrimary) return;
      if (press.down(performance.now(), e.clientX, e.clientY, Array.from(document.querySelectorAll(POPS)))) swallow(e);
    },
    true,
  );
  window.addEventListener('pointerup', (e) => e.isPrimary && press.up(performance.now()), true);
  window.addEventListener('pointercancel', (e) => e.isPrimary && press.cancel(), true);
  for (const type of FOLLOW) {
    window.addEventListener(
      type,
      (e) => {
        // detail 0 у click — Enter, пробел или программа чтения с экрана: это отдельное действие
        if (!e.isTrusted || (type === 'click' && e.detail === 0)) return;
        if (press.eats(type, performance.now())) swallow(e);
      },
      true,
    );
  }
}

/**
 * Закрытие нажатием по фону: и нажать, и отпустить надо на нём самом. Прокрутка, протягивание мимо
 * и click от касания, которым окно только что открыли, не закрывают.
 */
export function backdropPress(el: HTMLElement, close: () => void): () => void {
  let mine = false;
  const down = (e: PointerEvent) => {
    mine = e.isPrimary && e.button === 0 && e.target === el;
  };
  const click = (e: MouseEvent) => {
    const ok = mine && e.target === el;
    mine = false;
    if (ok) close();
  };
  // фокус остаётся в окне
  const hold = (e: MouseEvent) => e.target === el && e.preventDefault();
  el.addEventListener('pointerdown', down);
  el.addEventListener('mousedown', hold);
  el.addEventListener('click', click);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('mousedown', hold);
    el.removeEventListener('click', click);
  };
}
