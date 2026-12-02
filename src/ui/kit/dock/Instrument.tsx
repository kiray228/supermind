/**
 * Инструмент ввода (design-final §0, §5): ручка → табло → строка следующего шага → док → поле.
 * Верх панели не двигается между клавиатурой и страницами: высоту поля держит FieldArea. Если верх всё же сменил место
 * (клавиатура ниже 318, выросла строка текста, клавиатуру убрали жестом) — панель доезжает туда пружиной move,
 * а не прыгает: место считается без transform (offsetTop), поэтому движение окна-хозяина ему не мешает.
 */
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { track } from '../../motion/motion';
import './dock.css';

/** Чипы строки шага не забирают фокус у поля: клавиатура не прячется от каждого касания (как и кнопки дока) */
function keepFocus(e: MouseEvent) {
  if ((e.target as Element).closest('button')) e.preventDefault();
}

/** Верх элемента на странице без учёта transform — своих и предков */
function layoutTop(el: HTMLElement): number {
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) y += e.offsetTop;
  return y;
}

export function Instrument({ board, step, dock, area, grip, over, label }: {
  /** табло: поле текста, крупные цифры */
  board: ReactNode;
  /** строка следующего шага (чипы) */
  step?: ReactNode;
  dock: ReactNode;
  /** поле под доком — FieldArea */
  area: ReactNode;
  /** ручка из рисок сверху */
  grip?: boolean;
  /** над панелью: квитанция, подсказка */
  over?: ReactNode;
  label?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tr = track({ y: 0 }, [{ el, css: (v) => ({ transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none' }) }]);
    let last = layoutTop(el);
    // после замера раскладки, до отрисовки: новый верх показываем со старого места
    const check = () => {
      const now = layoutTop(el);
      const d = last - now;
      last = now;
      if (Math.abs(d) < 0.5) return;
      const v = tr.shift({ y: d });
      void tr.go({ y: 0 }, 'move', { velocity: v });
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    let raf = 0;
    const soon = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(check);
    };
    const vv = window.visualViewport;
    addEventListener('resize', soon);
    vv?.addEventListener('resize', soon);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      removeEventListener('resize', soon);
      vv?.removeEventListener('resize', soon);
    };
  }, []);

  return (
    <section ref={ref} className="kt-ins" aria-label={label}>
      {over}
      {grip && (
        <div className="kt-ins-grip" data-grip aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} />)}
        </div>
      )}
      <div className="kt-ins-board">{board}</div>
      {step && (
        <div className="kt-ins-step" onMouseDown={keepFocus}>
          {step}
        </div>
      )}
      <div className="kt-ins-dock">{dock}</div>
      {area}
    </section>
  );
}
