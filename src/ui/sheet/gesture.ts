/** Жест листа: решения (чистая логик — tests/sheet.test.ts) и слушатели касаний. Само движение — в panel.ts */
import { fingerVelocity, pickStop, rubber, unrubber, type Pt } from '../motion/springCore';

/** До этого сдвига палец ещё не выбрал направление, px */
export const SLOP = 8;
/** Рывок: скорость, px/с, и наименьший путь — случайное касание лист не закрывает */
export const FLICK_V = 500;
export const FLICK_MIN = 24;
/** Дальше этого «резинка» не тянется: вверх и вниз у листа, который сейчас закрыть нельзя */
export const STRETCH_UP = 96;
export const STRETCH_HELD = 180;
/** Палец постоял на содержимом — это выделение текста или перетаскивание, а не жест листа, мс */
const HOLD_MS = 400;

/** Что делает палец, сдвинувшийся на dx, dy. up — лист можно тянуть и вверх: под пальцем нечего прокручивать */
export function dragIntent(dx: number, dy: number, up: boolean): 'wait' | 'drag' | 'skip' {
  if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return 'wait';
  if (Math.abs(dy) < Math.abs(dx) * 1.2) return 'skip';
  return dy > 0 || up ? 'drag' : 'skip';
}

/** Первое же движение в сторону листа забираем у прокрутки: начатую браузер уже не отдаст */
export const claims = (dx: number, dy: number, up: boolean) => Math.abs(dy) >= Math.abs(dx) && (dy > 0 || (up && dy < 0));

/** Путь пальца → сдвиг листа: вниз 1:1, за краем — «резинка». locked — закрыть нельзя, вниз тоже «резинка» */
export function fingerToSheet(d: number, locked: boolean): number {
  if (d < 0) return rubber(d, STRETCH_UP);
  return locked ? rubber(d, STRETCH_HELD) : d;
}
/** Обратно: за что схватили оттянутый лист — оттуда он и продолжит, без скачка */
export function sheetToFinger(y: number, locked: boolean): number {
  if (y < 0) return unrubber(y, STRETCH_UP);
  return locked ? unrubber(y, STRETCH_HELD) : y;
}

/** Сколько протянуть лист этой высоты без рывка, чтобы он закрылся, px */
export const closeDistance = (height: number) => Math.max(72, Math.min(height * 0.3, 220));

/** Отпустили: сдвиг листа вниз (px), путь пальца вниз за этот жест, его скорость (px/с) и высота листа */
export function releaseSheet(y: number, path: number, v: number, height: number): 'close' | 'back' {
  // случайное касание, поймали въезжающий лист и не потянули вниз, повёл обратно вверх — передумал
  if (Math.min(y, path) < FLICK_MIN || v <= -FLICK_V) return 'back';
  return pickStop(y, v, [0, 2 * closeDistance(height)], undefined, FLICK_V) > 0 ? 'close' : 'back';
}

export interface DragOptions {
  /** можно ли тянуть отсюда. up — и вверх тоже, loose — за содержимое, а не за ручку или шапку */
  begin: (target: Element, y: number) => { up: boolean; loose: boolean } | null;
  /** лист сам куда-то едет — касание сразу его останавливает */
  catching: () => boolean;
  locked: () => boolean;
  /** остановить там, где видно; возвращает, насколько лист оттянут от своего места */
  grab: () => number;
  /** палец повёл лист: y — насколько он теперь оттянут от своего места */
  move: (y: number) => void;
  /** отпустили: путь пальца вниз (px) и его скорость (px/с). null — касание отменили */
  end: (r: { path: number; v: number } | null) => void;
}

export function attachDrag(el: HTMLElement, o: DragOptions) {
  /** x, y — где коснулись; base — путь пальца, который уже «съеден» к точке y0; on — лист под пальцем */
  let g: { id: number; x: number; y: number; y0: number; base: number; up: boolean; loose: boolean; on: boolean; moved: boolean; t0: number; pts: Pt[] } | null = null;

  const finger = (list: TouchList, id: number) => Array.from(list).find((t) => t.identifier === id);
  const cancel = () => {
    const on = g?.on;
    g = null;
    if (on) o.end(null);
  };

  // то, что под пальцем, успели убрать из окна: конец касания сюда уже не всплывёт
  const lost = (e: Event) => !el.contains(e.target as Node) && cancel();

  const onStart = (e: TouchEvent) => {
    // второй палец или жест, у которого потерялся конец, — лист на место
    if (g) cancel();
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
    const caught = o.catching();
    const zone = caught ? { up: true, loose: false } : o.begin(e.target, e.touches[0].clientY);
    if (!zone) return;
    e.target.addEventListener('touchend', lost, { once: true });
    e.target.addEventListener('touchcancel', lost, { once: true });
    const t = e.touches[0];
    const base = caught ? sheetToFinger(o.grab(), o.locked()) : 0;
    g = { id: t.identifier, x: t.clientX, y: t.clientY, y0: t.clientY, base, ...zone, on: caught, moved: false, t0: e.timeStamp, pts: [{ t: e.timeStamp, p: t.clientY }] };
  };

  const onMove = (e: TouchEvent) => {
    const t = g && finger(e.touches, g.id);
    if (!g || !t) return;
    // второй палец коснулся где угодно (и мимо листа: его touchstart сюда не дошёл) — лист на место
    if (e.touches.length > 1) return cancel();
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.on) {
      const intent = dragIntent(dx, dy, g.up);
      const selecting = g.loose && e.timeStamp - g.t0 > HOLD_MS && g.pts.length === 1;
      // жест уже забрала прокрутка, палец пошёл не туда или выделяет текст
      if (intent === 'skip' || selecting || !e.cancelable) {
        g = null;
        return;
      }
      if (claims(dx, dy, g.up)) e.preventDefault();
      g.pts.push({ t: e.timeStamp, p: t.clientY });
      if (intent === 'wait') return;
      // отсчёт — от этой точки: порог не превращается в скачок
      g.base = sheetToFinger(o.grab(), o.locked());
      g.y0 = t.clientY;
      g.on = g.moved = true;
    } else {
      if (e.cancelable) e.preventDefault();
      g.pts.push({ t: e.timeStamp, p: t.clientY });
      if (g.pts.length > 40) g.pts.shift();
      g.moved ||= Math.abs(dy) >= SLOP;
    }
    o.move(fingerToSheet(g.base + t.clientY - g.y0, o.locked()));
  };

  const onEnd = (e: TouchEvent) => {
    const cur = g;
    if (!cur || finger(e.touches, cur.id)) return;
    // отпустили, а другой палец ещё на экране — это не бросок
    if (e.touches.length) return cancel();
    g = null;
    if (!cur.on) return;
    // вели лист — это не нажатие на кнопку под пальцем
    if (cur.moved && e.cancelable) e.preventDefault();
    const path = cur.pts[cur.pts.length - 1].p - cur.y;
    o.end({ path: cur.moved ? path : 0, v: cur.moved ? fingerVelocity(cur.pts, e.timeStamp) : 0 });
  };

  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, { passive: false });
  el.addEventListener('touchend', onEnd, { passive: false });
  el.addEventListener('touchcancel', cancel);
  return {
    get active() {
      return !!g?.on;
    },
    /** Забыть жест: окно уже закрывается само */
    drop() {
      g = null;
    },
    detach() {
      g = null;
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', cancel);
    },
  };
}

export interface Edges {
  top: number;
  bottom: number;
  /** нижний край кнопок: запас под полоску «домой» с клавиатурой исчезает, а кнопки не должны прыгнуть */
  buttons: number;
}
/**
 * Лист встал по-новому: выросло содержимое, вышла клавиатура. На сколько сдвинуть его сейчас (y) и отдельно поднять низ (f),
 * чтобы верх и кнопки внизу остались там же, где были на экране, — а дальше их доведёт пружина.
 */
export function flipShift(was: Edges, now: Edges): { y: number; f: number } {
  const y = was.top - now.top;
  return { y, f: y - (was.buttons - now.buttons) };
}
