/**
 * Перетаскивание задач пальцем (мышью — обычный drag-and-drop браузера): строка поднимается сразу после удержания,
 * едет за пальцем 1:1, место под пальцем подсвечивается, у края экрана список сам прокручивается.
 * Отпустили — копия с той же скоростью летит к строке на новом месте; отменили — обратно.
 * Приёмники — группы, колонки канбана, квадранты матрицы (DropZone в Tasks.tsx регистрирует себя здесь).
 * Так же ездят и шапки разделов (kind 'section'): их принимают только разделы.
 */
import { hapticTick } from '../../ui/haptics';
import { moveAround, restRect } from '../../ui/motion/listMove';
import { track, type Track } from '../../ui/motion/motion';
import { fingerVelocity, type Pt } from '../../ui/motion/springCore';
import { rowsOf } from './doneMotion';

export type DragKind = 'task' | 'section';

interface Zone {
  el: HTMLElement;
  /** что принимает; нет — задачи */
  kind?: DragKind;
  /** pt — где отпустили (строки «Вручную» решают: выше или ниже середины) */
  onDrop: (taskId: string, pt?: { x: number; y: number }) => void;
  setOver: (v: boolean) => void;
  /** палец сдвинулся над приёмником (подсветка «перед / после») */
  hover?: (x: number, y: number) => void;
}

const zones = new Set<Zone>();

/** Приёмник: вернуть функцию снятия */
export function registerDropZone(z: Zone): () => void {
  zones.add(z);
  return () => void zones.delete(z);
}

const zoneAt = (x: number, y: number, kind: DragKind): Zone | null => {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  // самый вложенный приёмник под пальцем
  let best: Zone | null = null;
  for (const z of zones) if ((z.kind ?? 'task') === kind && z.el.contains(el) && (!best || best.el.contains(z.el))) best = z;
  return best;
};

/** Ближайший прокручиваемый предок по оси */
function scroller(el: Element | null, axis: 'x' | 'y'): HTMLElement | null {
  for (let n = el as HTMLElement | null; n && n !== document.body; n = n.parentElement) {
    const st = getComputedStyle(n);
    const ov = axis === 'y' ? st.overflowY : st.overflowX;
    if ((ov === 'auto' || ov === 'scroll') && (axis === 'y' ? n.scrollHeight > n.clientHeight : n.scrollWidth > n.clientWidth)) return n;
  }
  return null;
}

interface Lifted {
  row: HTMLElement;
  pos: Track<{ x: number; y: number }>;
  /** опустить на строку to (нет — растворить на месте) */
  land: (to: HTMLElement | null, velocity: { x: number; y: number }) => void;
}

let active = false;
let lifted: Lifted | null = null;

/** Поднять строку: копия поверх всего, настоящая остаётся бледным местом в списке */
function lift(row: HTMLElement, x: number, y: number): Lifted {
  const r = row.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.className = 'tk-drag-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.width = `${r.width}px`;
  const card = document.createElement('div');
  card.className = 'tk-drag-card';
  card.style.transformOrigin = `${x - r.left}px ${y - r.top}px`;
  const shadow = document.createElement('div');
  shadow.className = 'tk-drag-shadow';
  card.append(shadow, row.cloneNode(true));
  ghost.append(card);
  document.body.append(ghost);
  row.classList.add('tk-drag-src');

  const pos = track({ x: r.left, y: r.top }, [{ el: ghost, css: (v) => ({ transform: `translate3d(${v.x}px, ${v.y}px, 0)` }) }]);
  const up = track({ k: 0, o: 1 }, [
    { el: card, css: (v) => ({ transform: `scale(${1 + 0.03 * v.k})`, opacity: String(v.o) }) },
    { el: shadow, css: (v) => ({ opacity: String(v.k) }) },
  ]);
  pos.set({});
  void up.go({ k: 1 }, 'pop');

  const me: Lifted = {
    row,
    pos,
    land(to, velocity) {
      if (lifted === me) lifted = null;
      row.classList.remove('tk-drag-src');
      if (!to) return void up.go({ k: 0, o: 0 }, 'pop').then(() => ghost.remove());
      const at = restRect(to);
      // новое место не видно (за краем экрана, под нижней панелью) — копия растворяется по пути, а не ложится поверх
      const under = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
      const seen = !!under && (to.closest('.page-body') ?? document.body).contains(under);
      if (seen) to.style.visibility = 'hidden';
      void up.go({ k: 0, o: seen ? 1 : 0 }, seen ? 'move' : 'pop');
      void pos.go({ x: at.left, y: at.top }, 'move', { velocity, maxOver: 12 }).then(() => {
        to.style.visibility = '';
        ghost.remove();
      });
    },
  };
  lifted = me;
  return me;
}

/** Удержали — строка поднялась. Возвращает «положить обратно» (отпустили на месте или отменили) */
export function liftRow(row: HTMLElement, x: number, y: number): () => void {
  if (active) return () => undefined;
  const me = lift(row, x, y);
  return () => {
    if (lifted === me && !active) me.land(row, { x: 0, y: 0 });
  };
}

/** Начать перетаскивание строки задачи (или шапки раздела) пальцем из точки (x, y) */
export function startTouchDrag(taskId: string, row: HTMLElement, x: number, y: number, kind: DragKind = 'task') {
  if (active) return;
  active = true;
  const item = lifted?.row === row ? lifted : lift(row, x, y);
  const { pos } = item;
  // точка захвата: копия не прыгает под палец
  const from = pos.read().x;
  const dx = x - from.x;
  const dy = y - from.y;
  const path: { x: Pt[]; y: Pt[] } = { x: [], y: [] };
  let px = x;
  let py = y;
  let over: Zone | null = null;
  /** шаг прокрутки у края (таймер, а не кадры: так же и в фоне, и в тестах) */
  let raf: ReturnType<typeof setTimeout> | 0 = 0;
  /** прокрутка «по колонкам» (scroll-snap) возвращала бы сдвиг назад — на время перетаскивания выключаем */
  const unsnapped = new Map<HTMLElement, string>();
  const scrollBy = (s: HTMLElement, axis: 'x' | 'y', v: number) => {
    if (!unsnapped.has(s)) {
      unsnapped.set(s, s.style.scrollSnapType);
      s.style.scrollSnapType = 'none';
    }
    if (axis === 'y') s.scrollTop += v;
    else s.scrollLeft += v;
  };

  const setOver = (z: Zone | null) => {
    if (z === over) return;
    over?.setOver(false);
    over = z;
    if (z) {
      z.setOver(true);
      hapticTick();
    }
  };

  // у края — прокрутка того, что под пальцем (список вниз-вверх, канбан вбок)
  const EDGE = 56;
  const tick = () => {
    raf = 0;
    if (!active) return;
    let moved = false;
    const vy = py < EDGE ? -1 : py > window.innerHeight - EDGE ? 1 : 0;
    const vx = px < EDGE ? -1 : px > window.innerWidth - EDGE ? 1 : 0;
    // у самого края палец часто над полями страницы — что прокручивать, ищем чуть внутрь
    if (vy) {
      const s = scroller(document.elementFromPoint(px, py - vy * EDGE), 'y');
      if (s) {
        scrollBy(s, 'y', vy * 12);
        moved = true;
      }
    }
    if (vx) {
      const s = scroller(document.elementFromPoint(px - vx * EDGE, py), 'x');
      if (s) {
        scrollBy(s, 'x', vx * 14);
        moved = true;
      }
    }
    if (moved) {
      setOver(zoneAt(px, py, kind));
      raf = setTimeout(tick, 16);
    }
  };

  const move = (e: PointerEvent) => {
    px = e.clientX;
    py = e.clientY;
    path.x.push({ t: e.timeStamp, p: px });
    path.y.push({ t: e.timeStamp, p: py });
    pos.set({ x: px - dx, y: py - dy });
    setOver(zoneAt(px, py, kind));
    over?.hover?.(px, py);
    if (!raf) raf = setTimeout(tick, 16);
  };
  const block = (e: TouchEvent) => e.cancelable && e.preventDefault();
  const end = (drop: boolean, at = 0) => {
    if (!active) return;
    active = false;
    if (raf) clearTimeout(raf);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('touchmove', block);
    document.removeEventListener('visibilitychange', cancel);
    const z = over;
    setOver(null);
    for (const [s, v] of unsnapped) s.style.scrollSnapType = v;
    if (!drop || !z) return item.land(row.isConnected ? row : null, { x: 0, y: 0 });
    moveAround([row], () => z.onDrop(taskId, { x: px, y: py }));
    item.land(rowsOf(taskId)[0]?.querySelector<HTMLElement>(':scope > .sw-row') ?? null, {
      x: fingerVelocity(path.x, at),
      y: fingerVelocity(path.y, at),
    });
  };
  const up = (e: PointerEvent) => end(true, e.timeStamp);
  const cancel = () => end(false);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('touchmove', block, { passive: false });
  // свернули приложение посреди перетаскивания — отменить
  document.addEventListener('visibilitychange', cancel);
  setOver(zoneAt(px, py, kind));
}
