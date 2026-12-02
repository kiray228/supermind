/**
 * Крупные цифры «17:00 — 18:30» (42/700). Касание начала или конца делает его активным (метка ленты ведёт его);
 * второе касание активных цифр — набор цифрами (onType). Пока набирают, вместо значения — набранное «09:––».
 *   <TimeDigits start={1020} end={1110} active="start" onActive={setActive} onType={openKeys} />
 */
import { useRef, type ReactNode } from 'react';
import { t } from '../../../i18n/index';
import { hapticSelection } from '../../haptics';
import { hm } from './tape';
import { useShake } from './useMotion';
import '../tokens.css';
import './time.css';

export interface TimeDigitsProps {
  start?: number;
  /** конец, мин от 00:00 начала дня (после полуночи — больше 1440); нет — «––:––» */
  end?: number;
  active: 'start' | 'end';
  onActive(a: 'start' | 'end'): void;
  /** второе касание активных цифр → цифровой блок */
  onType(): void;
  /** набранное на цифровом блоке: показать вместо активного значения */
  text?: string;
  /** растёт — неверная клавиша: цифры вздрагивают */
  shake?: number;
  /** только начало (поле формы) */
  single?: boolean;
}

/** «09:––»: недобранное — бледнее */
function typed(s: string): ReactNode {
  return [...s].map((ch, i) => (ch === '–' ? <em key={i}>–</em> : ch));
}

/** Значения нет: «––:––» бледно и вразрядку — пустые места, а не сплошная черта */
const EMPTY = <span className="kt-tdg-none">––:––</span>;

export function TimeDigits({ start, end, active, onActive, onType, text, shake = 0, single }: TimeDigitsProps) {
  const refs = { start: useRef<HTMLButtonElement>(null), end: useRef<HTMLButtonElement>(null) };
  // неверная клавиша: цифры толкнуло вбок, пружина возвращает
  useShake(() => refs[active].current, shake);

  const tap = (side: 'start' | 'end') => {
    hapticSelection();
    if (side === active) onType();
    else onActive(side);
  };
  const show = (side: 'start' | 'end', v: number | undefined) => {
    if (text !== undefined && side === active) return typed(text);
    if (v === undefined) return EMPTY;
    return (
      <>
        {hm(v)}
        {side === 'end' && v >= 1440 && <sup>+1</sup>}
      </>
    );
  };
  const aria = (side: 'start' | 'end', v: number | undefined) => {
    const name = side === 'start' ? t('Начало') : t('Конец');
    const val = v === undefined ? t('не задан') : hm(v);
    return side === active ? `${name} ${val}. ${t('Нажмите ещё раз, чтобы набрать')}` : `${name} ${val}`;
  };
  const btn = (side: 'start' | 'end', v: number | undefined) => (
    <button
      ref={refs[side]}
      type="button"
      className={`kt-tdg-n${side === active ? ' on' : ''}${side === active && text !== undefined ? ' is-typing' : ''}`}
      aria-label={aria(side, v)}
      aria-pressed={side === active}
      onClick={() => tap(side)}
    >
      {show(side, v)}
    </button>
  );

  return (
    <div className="kt-tdg">
      {btn('start', start)}
      {!single && (
        <>
          <i className="kt-tdg-to" aria-hidden="true" />
          {btn('end', end)}
        </>
      )}
    </div>
  );
}
