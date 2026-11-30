/**
 * Плавный уход окна и смахивание листа вниз (телефон) — одним хуком, без изменений в логике закрытия.
 *
 * Окно закрывается как раньше — сразу: ответы, сохранение, фокус, Escape и «назад» анимацию не ждут.
 * Уезжает его снимок (.shm-ghost): он не .modal-backdrop, поэтому не считается открытым окном
 * (hasOverlay, closeTopOverlay, ловушка фокуса), не ловит нажатия и сам исчезает — в крайнем случае по таймеру.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { motionLite } from './motionMode';
import { dragIntent, GRAB_H, releaseSpeed, sheetRelease, type DragPoint } from './sheetMotionCore';
import './sheetMotion.css';

/** Окна и меню поверх экрана: верхнее — последнее */
export const OVERLAYS = '.modal-backdrop, .menu-layer, .kb-menu-backdrop';

/** Уход с экрана: короче входа (--dur-3) */
const EXIT_MS = 180;
/** Возврат недотянутого листа (--dur-2) с запасом */
const BACK_MS = 260;

/** За это лист не тянут: у них свои нажатия и жесты */
const TOUCHY =
  'button, a, input, textarea, select, label, summary, audio, video, iframe, [contenteditable]:not([contenteditable="false"]), [draggable="true"], [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"]';

type Exit = 'sheet' | 'pop' | 'drop';

const media = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
/** На этой ширине окна — листы снизу (index.css) */
const isSheetWidth = () => media('(max-width: 640px)');
const still = () => motionLite() || media('(prefers-reduced-motion: reduce)');

const isTop = (el: Element) => {
  const all = document.querySelectorAll(OVERLAYS);
  return all[all.length - 1] === el;
};

/** Второе нажатие двойного — не отдельное действие, мс */
const DOUBLE_MS = 300;
let guardUntil = 0;
let guarded = false;
/**
 * Окно закрыли двойным нажатием: второе попадает уже в то, что под ним, — затемнение или кнопка нижнего окна
 * его не слушают. Escape и «назад» (closeTopOverlay) это не касается: они закрывают следующее окно сразу.
 */
function ignoreDoubleTap() {
  guardUntil = performance.now() + DOUBLE_MS;
  if (guarded) return;
  guarded = true;
  const swallow = (e: MouseEvent) => {
    if (!e.isTrusted || performance.now() > guardUntil || !(e.target instanceof Element)) return;
    const repeat = e.type === 'click' ? e.detail > 1 && e.target.closest('.modal-backdrop') : e.target.matches('.modal-backdrop');
    if (!repeat) return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('pointerdown', swallow, true);
  window.addEventListener('click', swallow, true);
}

/** Насколько окно сейчас сдвинуто вниз (палец, возврат или анимация входа) */
function shiftY(panel: HTMLElement): number {
  const tr = getComputedStyle(panel).transform;
  if (!tr || tr === 'none') return 0;
  return Math.max(0, new DOMMatrixReadOnly(tr).m42);
}

/**
 * Показать, как окно уходит: его снимок встаёт на то же место и уезжает. Вызывать ДО закрытия, пока окно на экране.
 * bd — затемнение (.modal-backdrop), первый элемент внутри — само окно. Возвращает «убрать снимок».
 */
export function playExit(bd: HTMLElement, exit: Exit = isSheetWidth() ? 'sheet' : 'pop'): (() => void) | undefined {
  ignoreDoubleTap();
  const panel = bd.firstElementChild;
  const parent = bd.parentNode;
  if (!(panel instanceof HTMLElement) || !parent || !bd.isConnected || document.hidden || still()) return;
  try {
    const bs = getComputedStyle(bd);
    const ps = getComputedStyle(panel);
    const ghost = document.createElement('div');
    // остальные классы затемнения нужны: от них зависит вид окна (.qa-backdrop .qa-modal)
    ghost.className = bd.className;
    ghost.classList.remove('modal-backdrop');
    ghost.classList.add('shm-ghost', `shm-${exit}`);
    ghost.setAttribute('inert', '');
    ghost.setAttribute('aria-hidden', 'true');
    // размеры — в пикселях: клавиатура уберётся, а снимок не прыгнет
    Object.assign(ghost.style, { top: bs.top, left: bs.left, width: bs.width, height: bs.height, zIndex: bs.zIndex });
    ghost.style.setProperty('--shm-ms', `${EXIT_MS}ms`);
    // смахнули пальцем — продолжает движение, а не разгоняется заново
    if (shiftY(panel) > 0) ghost.style.setProperty('--shm-ease', 'var(--ease-out)');

    const dim = document.createElement('div');
    dim.className = 'shm-dim';
    Object.assign(dim.style, { backgroundColor: bs.backgroundColor, opacity: bs.opacity });

    const copy = panel.cloneNode(true) as HTMLElement;
    const scrolls: [Element, number, number][] = [];
    const from = [panel, ...panel.querySelectorAll('*')];
    const to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((el, i) => {
      const c = to[i];
      if (el.scrollTop || el.scrollLeft) scrolls.push([c, el.scrollTop, el.scrollLeft]);
      if (el instanceof HTMLTextAreaElement) (c as HTMLTextAreaElement).value = el.value;
      else if (el instanceof HTMLSelectElement) (c as HTMLSelectElement).selectedIndex = el.selectedIndex;
    });
    copy.querySelectorAll(`${OVERLAYS}, iframe, audio, video`).forEach((el) => el.remove());
    // имена сняты: переключатели снимка не сбросят выбор в настоящем окне
    copy.querySelectorAll('[name]').forEach((el) => el.removeAttribute('name'));
    // снимок — не окно: иначе его посчитают открытым
    copy.removeAttribute('role');
    copy.removeAttribute('aria-modal');
    copy.classList.add('shm-out');
    Object.assign(copy.style, {
      position: 'absolute',
      margin: '0',
      left: `${panel.offsetLeft}px`,
      top: `${panel.offsetTop}px`,
      boxSizing: ps.boxSizing,
      width: ps.width,
      height: ps.height,
      minWidth: '0',
      minHeight: '0',
      maxWidth: 'none',
      maxHeight: 'none',
      // закрыли во время входа или перетаскивания — уходит с того места, где его видно
      transform: ps.transform,
      opacity: ps.opacity,
    });

    ghost.append(dim, copy);
    // рядом с окном, а не в body: те же слои и переменные, а следующее окно встанет выше
    parent.insertBefore(ghost, bd);
    for (const [el, top, left] of scrolls) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
    const remove = () => {
      clearTimeout(timer);
      ghost.remove();
    };
    // animationend может не прийти (скрытая вкладка, отключённые анимации) — тогда по таймеру
    const timer = setTimeout(remove, EXIT_MS + 120);
    copy.addEventListener('animationend', (e) => e.target === copy && remove());
    return remove;
  } catch {
    // без анимации, но окно всё равно закроется
    return;
  }
}

/**
 * Смахивание листа вниз: за полосу у верхнего края и за шапку ([data-sheet-head]), но не за кнопки и поля.
 * Прокрученное окно не тянется — палец прокручивает его обратно. close — обычное закрытие окна со всеми
 * его проверками; если окно после него осталось, оно возвращается на место. held — есть несохранённый ввод:
 * лист тянется, но всегда возвращается (случайный рывок не должен его стереть; крестик закрывает как обычно).
 */
function attachSwipe(bd: HTMLElement, panel: HTMLElement, close: () => void, held: () => boolean): () => void {
  let g: { id: number; x: number; y: number; base: number; on: boolean; offset: number; points: DragPoint[] } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    clearTimeout(timer);
    // animation остаётся none: иначе окно въехало бы заново
    panel.style.transition = '';
    panel.style.transform = '';
  };
  const settle = () => {
    clearTimeout(timer);
    if (!panel.style.transform) return;
    if (still()) return clear();
    panel.style.transition = 'transform var(--dur-2) var(--ease-out)';
    panel.style.transform = 'translateY(0)';
    timer = setTimeout(clear, BACK_MS);
  };
  const cancel = () => {
    const on = g?.on;
    g = null;
    if (on) settle();
  };
  const finger = (list: TouchList, id: number) => Array.from(list).find((t) => t.identifier === id);

  const onStart = (e: TouchEvent) => {
    // второй палец или жест, у которого потерялся конец, — лист на место
    if (g) cancel();
    if (e.touches.length !== 1 || !isSheetWidth() || panel.scrollTop > 0) return;
    const el = e.target as Element;
    if (el.closest(TOUCHY)) return;
    const t = e.touches[0];
    if (!el.closest('[data-sheet-head]') && t.clientY - panel.getBoundingClientRect().top > GRAB_H) return;
    if (!isTop(bd)) return;
    g = { id: t.identifier, x: t.clientX, y: t.clientY, base: 0, on: false, offset: 0, points: [{ t: e.timeStamp, y: t.clientY }] };
  };
  const onMove = (e: TouchEvent) => {
    const t = g && finger(e.touches, g.id);
    if (!g || !t) return;
    if (!g.on) {
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      const intent = dragIntent(dx, dy);
      // жест уже забрала прокрутка или палец пошёл не вниз
      if (intent === 'skip' || !e.cancelable) {
        g = null;
        return;
      }
      // первое же движение вниз забираем у прокрутки, иначе потом браузер его не отдаст
      if (dy > 0 && dy >= Math.abs(dx)) e.preventDefault();
      g.points.push({ t: e.timeStamp, y: t.clientY });
      if (intent === 'wait') return;
      clearTimeout(timer);
      g.on = true;
      g.base = shiftY(panel);
      g.y = t.clientY;
      panel.style.animation = 'none';
      panel.style.transition = 'none';
    } else {
      g.points.push({ t: e.timeStamp, y: t.clientY });
      if (g.points.length > 30) g.points.shift();
      if (e.cancelable) e.preventDefault();
    }
    g.offset = Math.max(0, g.base + t.clientY - g.y);
    panel.style.transform = `translateY(${g.offset}px)`;
  };
  const onEnd = (e: TouchEvent) => {
    const cur = g;
    if (!cur || finger(e.touches, cur.id)) return;
    g = null;
    if (!cur.on) return;
    // после перетаскивания нажатия нет — оно попало бы в то, что под окном
    if (e.cancelable) e.preventDefault();
    const verdict = sheetRelease({ offset: cur.offset, speed: releaseSpeed(cur.points, e.timeStamp), height: panel.offsetHeight });
    // поверх успело открыться другое окно — это не закрываем
    if (verdict === 'back' || held() || !isTop(bd)) return settle();
    close();
    // проверка не дала закрыть — окно возвращается целым
    clearTimeout(timer);
    timer = setTimeout(settle, 50);
  };

  panel.addEventListener('touchstart', onStart, { passive: true });
  panel.addEventListener('touchmove', onMove, { passive: false });
  panel.addEventListener('touchend', onEnd, { passive: false });
  panel.addEventListener('touchcancel', cancel);
  return () => {
    clearTimeout(timer);
    g = null;
    panel.removeEventListener('touchstart', onStart);
    panel.removeEventListener('touchmove', onMove);
    panel.removeEventListener('touchend', onEnd);
    panel.removeEventListener('touchcancel', cancel);
  };
}

/**
 * Подключить окно, которое появляется и исчезает из DOM: ref — на затемнение (.modal-backdrop),
 * первый элемент внутри — само окно, шапка — с атрибутом data-sheet-head. onClose — обычное закрытие.
 * off — ничего не делать (общие компоненты, где движение включают отдельным окнам); held — см. attachSwipe.
 */
export function useSheetMotion<T extends HTMLElement>(onClose: () => void, off = false, held = false): RefObject<T | null> {
  const ref = useRef<T>(null);
  const latest = useRef({ onClose, held });
  useLayoutEffect(() => {
    latest.current = { onClose, held };
  });
  useLayoutEffect(() => {
    const bd = ref.current;
    const panel = bd?.firstElementChild;
    if (off || !bd || !(panel instanceof HTMLElement)) return;
    const detach = attachSwipe(bd, panel, () => latest.current.onClose(), () => latest.current.held);
    return () => {
      const drop = playExit(bd);
      detach();
      // окно на самом деле не ушло (двойной запуск эффектов при разработке, скрытие раздела) — снимок не нужен
      if (drop) queueMicrotask(() => bd.isConnected && drop());
    };
  }, [off]);
  return ref;
}
