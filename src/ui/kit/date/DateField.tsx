/**
 * Дата в форме (финансы, цели, долги, привычки) вместо <input type="date">: строка-значение набора «Дата · 25 ноября ⌄»
 * (RowValue), касание раскрывает месяц прямо под ней; выбрали день — месяц сворачивается. Необязательную дату убирает «×».
 *   <DateField label={t('Дата')} value={date} onChange={setDate} optional />
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../../i18n/index';
import { todayYmd } from '../../../utils/mapTasks';
import { hapticSelection } from '../../haptics';
import { motionLevel, track, type Track } from '../../motion/motion';
import { cx } from '../cx';
import { RowValue } from '../Field';
import { DateGrid } from './DateGrid';
import { dayLong } from './label';
import type { Ymd } from './grid';

/** Выбрали день — дать увидеть выбор и свернуть, мс */
const CLOSE_MS = 260;

export function DateField({
  label,
  value,
  onChange,
  optional,
  min,
  max,
  placeholder,
}: {
  label: string;
  value?: Ymd;
  onChange(v: Ymd | undefined): void;
  optional?: boolean;
  min?: Ymd;
  max?: Ymd;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [today] = useState(todayYmd);
  const id = useId();
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const toggle = () => {
    clearTimeout(timer.current);
    hapticSelection();
    setOpen((x) => !x);
  };
  const pick = (v: Ymd | undefined) => {
    // обязательную дату касанием не снять
    if (!v && !optional) return;
    onChange(v);
    clearTimeout(timer.current);
    if (v) timer.current = window.setTimeout(() => setOpen(false), CLOSE_MS);
  };

  return (
    <div className={cx('kt-df', open && 'open')}>
      <RowValue
        label={label}
        value={value ? dayLong(value, today) : undefined}
        placeholder={placeholder ?? t('Не выбрана')}
        onClick={toggle}
        expanded={open}
        controls={id}
        onClear={optional ? () => onChange(undefined) : undefined}
        clearLabel={`${t('Убрать дату')}: ${label}`}
      />
      {open && (
        <Reveal id={id}>
          <DateGrid value={value} onChange={pick} today={today} min={min} max={max} label={label} />
        </Reveal>
      )}
    </div>
  );
}

/** Месяц проявляется и чуть съезжает вниз (высоту окна плавно меняет сам лист) */
function Reveal({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const tr = useRef<Track<{ a: number }> | null>(null);
  useLayoutEffect(() => {
    tr.current = track({ a: 0 }, [{ el: ref.current!, css: (v) => ({ opacity: String(Math.max(0, Math.min(1, v.a))), transform: v.a < 1 ? `translate3d(0, ${(v.a - 1) * 12}px, 0)` : 'none' }) }]);
    void tr.current.go({ a: 1 }, 'move', { fade: 'in' });
    // раскрытый месяц ниже края окна — докрутить, чтобы его было видно целиком (лист к этому кадру уже вырос)
    const raf = requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: motionLevel() === 'reduced' ? 'auto' : 'smooth' }));
    return () => {
      cancelAnimationFrame(raf);
      tr.current?.grab();
    };
  }, []);
  return (
    <div ref={ref} id={id} className="kt-df-pop">
      {children}
    </div>
  );
}
