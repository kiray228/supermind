/**
 * Цифровой блок — одна деталь на время, числа и суммы. Клавиши 58 (на узком экране 52), цифры на --well,
 * знаки без подложки. Клавиши отдаются строкой: '0'…'9', ':', ',', '000', '⌫', '+', '−', '×', '÷' (см. keypad.ts).
 *   <Keypad layout="time" onKey={(k) => setS(timeKey(s, k))} />
 */
import { Backspace } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { hapticSelection } from '../../haptics';
import { usePress } from '../usePress';
import '../tokens.css';
import './time.css';

export type KeypadLayout = 'time' | 'number' | 'money';

/** Раскладки построчно; '' — пустое место */
const LAYOUTS: Record<KeypadLayout, string[]> = {
  time: ['1', '2', '3', '4', '5', '6', '7', '8', '9', ':', '0', '⌫'],
  number: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'],
  // 4×4: справа действия, внизу «,» «0» «000» «⌫». Деление — с клавиатуры компьютера («/»)
  money: ['1', '2', '3', '+', '4', '5', '6', '−', '7', '8', '9', '×', ',', '0', '000', '⌫'],
};
const OPS = new Set(['+', '−', '×', '÷', ':', '⌫']);

export function Keypad({ layout, onKey, disabled }: { layout: KeypadLayout; onKey(k: string): void; disabled?: string[] }) {
  return (
    <div className={`kt-kp kt-kp-${layout}`} role="group" aria-label={t('Цифры')} data-no-drag="">
      {LAYOUTS[layout].map((k, i) =>
        k ? (
          <Key key={k} k={k} disabled={disabled?.includes(k)} onKey={onKey} />
        ) : (
          <span key={`gap${i}`} className="kt-kp-k is-gap" aria-hidden="true" />
        ),
      )}
    </div>
  );
}

function Key({ k, disabled, onKey }: { k: string; disabled?: boolean; onKey(k: string): void }) {
  const { ref, onPointerDown, onClickCapture } = usePress<HTMLButtonElement>({ disabled });
  return (
    <button
      ref={ref}
      type="button"
      className={`kt-kp-k${OPS.has(k) ? ' is-op' : ''}`}
      disabled={disabled}
      aria-label={k === '⌫' ? t('Стереть') : undefined}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onClick={() => {
        hapticSelection();
        onKey(k);
      }}
    >
      {k === '⌫' ? <Backspace weight="regular" /> : k}
    </button>
  );
}
