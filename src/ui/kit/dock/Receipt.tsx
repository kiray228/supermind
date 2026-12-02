/**
 * Квитанция после создания (design-final §2, §5): тёмная плашка 54 над панелью — «Завтра · Работа» + «Открыть».
 * Поднимается snappy, уходит через 3 с или при следующем вводе (pop вниз), потом onDone — хозяин её убирает.
 * Ставить в слот over у Instrument: так она стоит над панелью и едет вместе с её верхом.
 */
import { useLayoutEffect, useRef } from 'react';
import { CheckCircle } from '@phosphor-icons/react';
import { track } from '../../motion/motion';
import './dock.css';

const SHOW_MS = 3000;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function Receipt({ text, action, onDone }: { text: string; action?: { label: string; onClick(): void }; onDone(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tr = track({ y: 26, o: 0 }, [{ el, css: (v) => ({ transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none', opacity: String(clamp(v.o)) }) }]);
    tr.set({ y: 26, o: 0 });
    void tr.go({ y: 0, o: 1 }, 'snappy', { fade: 'in' });
    let gone = false;
    let alive = true;
    const leave = () => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      document.removeEventListener('input', leave, true);
      void tr.go({ y: 26, o: 0 }, 'pop', { fade: 'out' }).then(() => alive && done.current());
    };
    const timer = setTimeout(leave, SHOW_MS);
    // следующий ввод — квитанция больше не нужна
    document.addEventListener('input', leave, true);
    return () => {
      gone = true;
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('input', leave, true);
    };
  }, [text]);

  return (
    <div ref={ref} className="kt-rcp" role="status" aria-live="polite">
      <CheckCircle className="kt-rcp-ic" size={22} weight="fill" aria-hidden="true" />
      <span className="kt-rcp-tx">{text}</span>
      {action && (
        <button type="button" className="kt-rcp-btn" onMouseDown={(e) => e.preventDefault()} onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
