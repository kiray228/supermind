/** Где встать меню у кнопки или точки касания. Чистая логика, без DOM — проверяется тестом */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Placed {
  left: number;
  top: number;
  /** выше этого меню прокручивается внутри себя */
  maxHeight: number;
  side: 'down' | 'up';
  /** точка роста и ухода относительно левого верхнего угла меню */
  ox: number;
  oy: number;
  /** поместилось целиком, без прокрутки */
  fits: boolean;
}
export interface PlaceOpts {
  /** start — левым краем к левому краю кнопки, end — правым к правому, center — серединой, auto — по половине экрана */
  align?: 'start' | 'end' | 'center' | 'auto';
  /** откуда пробовать сначала: снизу или сверху от кнопки */
  side?: 'down' | 'up';
  /** зазор от кнопки, px */
  gap?: number;
}

/** Ниже этого меню на компьютере не сжимается, даже если места мало, px */
const MIN_H = 120;

/**
 * anchor — кнопка (или точка нулевого размера), size — настоящий размер меню, view — видимая часть экрана
 * (уже без выреза сверху, клавиатуры и полоски снизу). Не помещается в выбранную сторону — другая;
 * ни с одной стороны, но в видимой части целиком — встаёт поверх кнопки, без прокрутки;
 * выше всей видимой части — там, где места больше, с прокруткой (у точки касания — во всю высоту).
 */
export function placeMenu(anchor: Box, size: { w: number; h: number }, view: Box, o: PlaceOpts = {}): Placed {
  const gap = o.gap ?? 6;
  const tall = view.bottom - view.top;
  // кнопка может уйти под клавиатуру или за край: места у неё — не больше всей видимой части
  const below = Math.min(tall, view.bottom - anchor.bottom - gap);
  const above = Math.min(tall, anchor.top - gap - view.top);
  const first = o.side ?? 'down';
  const room = (s: 'down' | 'up') => (s === 'down' ? below : above);
  const other = first === 'down' ? 'up' : 'down';
  const side = size.h <= room(first) ? first : size.h <= room(other) ? other : room(first) >= room(other) ? first : other;
  // меню в точке касания (правая кнопка) ничего не заслоняет — длинному отдаём всю высоту
  const point = anchor.right - anchor.left < 1 && anchor.bottom - anchor.top < 1;
  const whole = size.h <= tall || point;
  const maxHeight = whole ? Math.floor(tall) : Math.max(Math.min(MIN_H, tall), Math.floor(room(side)));
  const h = Math.min(size.h, maxHeight);
  const want = side === 'down' ? anchor.bottom + gap : anchor.top - gap - h;
  // кнопка ушла под клавиатуру или за край — меню всё равно целиком в видимой части
  const top = Math.max(view.top, Math.min(want, view.bottom - h));

  const cx = (anchor.left + anchor.right) / 2;
  const align = o.align && o.align !== 'auto' ? o.align : cx > (view.left + view.right) / 2 ? 'end' : 'start';
  const x = align === 'start' ? anchor.left : align === 'end' ? anchor.right - size.w : cx - size.w / 2;
  const left = Math.max(view.left, Math.min(x, view.right - size.w));

  const cy = (anchor.top + anchor.bottom) / 2;
  return {
    left,
    top,
    maxHeight,
    side,
    ox: Math.round(Math.max(0, Math.min(size.w, cx - left))),
    // по высоте — от кнопки, но не дальше половины её высоты за край меню
    oy: Math.round(Math.max(-24, Math.min(h + 24, cy - top))),
    fits: size.h <= maxHeight,
  };
}
