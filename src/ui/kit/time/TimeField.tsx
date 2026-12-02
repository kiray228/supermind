/**
 * Время в формах (привычки, фокус, напоминания…) вместо <input type="time">: строка «Время · 18:30»;
 * касание раскрывает на месте крупные цифры и ленту дня. Касание цифр — цифровой блок.
 * Пока времени нет, раскрытие его не ставит: цифры «––:––», значение появляется от ленты или набора.
 * Необязательное время снимается «×».
 *   <TimeField label={t('Время')} value={time} onChange={setTime} optional />
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../../i18n/index';
import { hapticWarn } from '../../haptics';
import { motionLevel, track } from '../../motion/motion';
import { RowValue } from '../Field';
import { Keypad } from './Keypad';
import { timeKey, timeStart, type TimeState } from './keypadCore';
import { TimeDigits } from './TimeDigits';
import { TimeTape } from './TimeTape';
import { hm, minOfHm } from './tape';
import '../tokens.css';
import './time.css';

const NONE: never[] = [];
/** где стоит лента, если времени ещё нет */
const DEFAULT = 9 * 60;

export function TimeField({ label, value, onChange, optional }: { label: string; value?: string; onChange(v: string | undefined): void; optional?: boolean }) {
  const [open, setOpen] = useState(false);
  const [keys, setKeys] = useState<TimeState | null>(null);
  const [shake, setShake] = useState(0);
  const pane = useRef<HTMLDivElement>(null);
  const id = useId();
  const m = value ? minOfHm(value) : NaN;
  const at = Number.isFinite(m) ? m : DEFAULT;

  // раскрылось — въезжает сверху
  useLayoutEffect(() => {
    if (!open || !pane.current || motionLevel() === 'reduced') return;
    void track({ y: -10, o: 0 }, [{ el: pane.current, css: (v) => ({ transform: `translate3d(0, ${v.y}px, 0)`, opacity: String(Math.min(1, Math.max(0, v.o))) }) }]).go({ y: 0, o: 1 }, 'move');
  }, [open]);

  const toggle = () => {
    setKeys(null);
    setOpen(!open);
  };
  const key = (k: string) => {
    const s = timeKey(keys ?? timeStart(), k);
    if (s.bad) {
      hapticWarn();
      setShake((n) => n + 1);
      return;
    }
    if (s.done && s.minutes !== undefined) {
      onChange(hm(s.minutes));
      setKeys(null);
      return;
    }
    setKeys(s);
  };
  const closeKeys = () => {
    if (keys?.minutes !== undefined) onChange(hm(keys.minutes));
    setKeys(null);
  };

  return (
    <div className="kt-tf">
      <RowValue
        label={label}
        value={value}
        placeholder={t('Не задано')}
        onClick={toggle}
        expanded={open}
        controls={id}
        onClear={optional ? () => (onChange(undefined), setOpen(false)) : undefined}
      />
      {open && (
        <div ref={pane} id={id} className="kt-tf-pane">
          <TimeDigits single start={Number.isFinite(m) ? m : undefined} active="start" onActive={() => {}} onType={() => (keys ? closeKeys() : setKeys(timeStart()))} text={keys?.text} shake={shake} />
          {keys ? (
            <div className="kt-tf-keys">
              <Keypad layout="time" onKey={key} />
            </div>
          ) : (
            <TimeTape single start={at} dur={0} active="start" busy={NONE} label={label} onChange={(v) => onChange(hm(v.start))} />
          )}
        </div>
      )}
    </div>
  );
}
