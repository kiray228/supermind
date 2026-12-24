/**
 * Ближайшее действие цели одним касанием — общее для карточки в списке и «Сегодня»:
 * шаг, этап, задача — кружок; число и процент — «+1»; копилка — «Пополнить»; шагов нет — поле «какой следующий».
 */
import { useState } from 'react';
import { Check, Plus, Sparkle } from '@phosphor-icons/react';
import { fmtNum, type Goal, type GoalMove, type LifeArea } from '../model';
import { addSteps, doMove } from '../store';
import { hapticTick } from '../../ui/haptics';
import { t } from '../../i18n/index';
import { StepsSheet } from './StepsSheet';

/** Отмечается кружком: шаг, этап без шагов, задача */
export type CheckMove = Extract<GoalMove, { id: string }>;
export const isCheck = (m: GoalMove | null): m is CheckMove => !!m && 'id' in m;

export function MoveCheck({ title, on, onClick }: { title: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={'gl-check gl-mv-check' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={on ? t('Снять отметку: {title}', { title }) : t('Выполнить шаг: {title}', { title })}
      onClick={(e) => {
        e.stopPropagation();
        hapticTick();
        onClick();
      }}
    >
      {on && <Check size={13} weight="bold" />}
    </button>
  );
}

/** Подпись кнопки числа и процента: «+1», «−0,5», «+10%» */
export function deltaText(m: Extract<GoalMove, { kind: 'number' | 'percent' }>): string {
  return `${m.delta > 0 ? '+' : '−'}${fmtNum(Math.abs(m.delta))}${m.kind === 'percent' ? '%' : ''}`;
}

/** Кнопка-таблетка справа: «+1», «Пополнить», «Завершить» */
export function MovePill({ goal, move, onDeposit }: { goal: Goal; move: Extract<GoalMove, { kind: 'number' | 'percent' | 'savings' | 'finish' }>; onDeposit?: () => void }) {
  const label = move.kind === 'savings' ? t('Пополнить') : move.kind === 'finish' ? t('Завершить') : deltaText(move);
  return (
    <button
      type="button"
      className="gl-pill-btn"
      aria-label={`${label}: ${goal.title}`}
      onClick={(e) => {
        e.stopPropagation();
        hapticTick();
        if (move.kind === 'savings') onDeposit?.();
        else doMove(goal.id, move);
      }}
    >
      {move.kind === 'savings' && <Plus size={13} weight="bold" />}
      {label}
    </button>
  );
}

/** Шагов впереди нет: строка-вопрос превращается в поле; рядом — «Разбить на шаги» с ИИ */
export function NextStepAsk({ goal, area, any, ask }: { goal: Goal; area?: LifeArea; any: boolean; ask?: string }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const [split, setSplit] = useState(false);
  const save = () => {
    if (v.trim()) addSteps(goal.id, [v]);
    setV('');
    setEdit(false);
  };
  const label = ask ?? (any ? t('Какой следующий шаг?') : t('Какой первый маленький шаг?'));
  return (
    <span className="gl-ask" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => (edit || split) && e.stopPropagation()}>
      {edit ? (
        <span className="gl-ask-row">
          <input
            className="gl-ask-input"
            value={v}
            autoFocus
            maxLength={200}
            placeholder={t('Что можно сделать за 15 минут?')}
            aria-label={label}
            enterKeyHint="done"
            onChange={(e) => setV(e.target.value)}
            onBlur={() => !v.trim() && setEdit(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) save();
              if (e.key === 'Escape') {
                setV('');
                setEdit(false);
              }
            }}
          />
          {v.trim() && (
            <button type="button" className="gl-pill-btn" onClick={save}>
              {t('Добавить')}
            </button>
          )}
        </span>
      ) : (
        <span className="gl-ask-row">
          <button type="button" className="gl-ask-btn" onClick={() => setEdit(true)}>
            <Plus size={15} weight="bold" />
            <span className="ellipsis">{label}</span>
          </button>
          <button type="button" className="gl-ask-ai" onClick={() => setSplit(true)} aria-label={t('Разбить на шаги')} title={t('Разбить на шаги')}>
            <Sparkle size={17} weight="fill" />
          </button>
        </span>
      )}
      {split && <StepsSheet goal={goal} area={area} onAccept={(list) => addSteps(goal.id, list)} onClose={() => setSplit(false)} />}
    </span>
  );
}
