/** Карточка «Первые шаги» (экран «Сегодня»): чек-лист первой недели, отметки — из данных */
import { Check, ChevronDown, X } from 'lucide-react';
import { CaretRight } from '../ui/dirIcons';
import type { FirstStepsCardData } from './useFirstSteps';
import { t } from '../i18n/index';
import './onboarding.css';

/**
 * compact — день ещё пуст, рядом уже стоят кнопки «Добавить задачу» и «Завести привычку»: видны только заголовок и один следующий шаг
 */
export function FirstSteps({ data, compact, onExpand }: { data: FirstStepsCardData; compact: boolean; onExpand: () => void }) {
  const { steps, done, dismiss, pick } = data;
  const left = steps.filter((s) => !s.done);
  // то, что уже предлагают кнопки рядом, не повторяем — здесь другой шаг, если он есть
  const shown = compact ? [left.find((s) => s.act !== 'task' && s.act !== 'habit-new') ?? left[0]] : steps;
  return (
    <section className="card fs-card" aria-label={t('Первые шаги')}>
      <div className="fs-head">
        <div className="grow">
          <div className="fs-title">{t('Первые шаги')}</div>
          <div className="fs-sub">{t('Сделано {done} из {total}', { done, total: steps.length })}</div>
        </div>
        <button className="icon-btn fs-close" onClick={dismiss} aria-label={t('Скрыть «Первые шаги»')} title={t('Скрыть')}>
          <X size={18} />
        </button>
      </div>
      <div className="fs-bar" aria-hidden>
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="fs-list">
        {shown.map((s) => (
          <li key={s.id}>
            <button className={`fs-step${s.done ? ' done' : ''}`} onClick={() => void pick(s)} disabled={s.done}>
              <span className="fs-check" aria-hidden>
                {s.done && <Check size={13} strokeWidth={3} />}
              </span>
              <span className="fs-text">
                <b>{s.title}</b>
                {!s.done && <small>{s.hint}</small>}
              </span>
              {!s.done && <CaretRight size={15} weight="bold" className="fs-chev" />}
            </button>
          </li>
        ))}
      </ul>
      {compact && left.length > 1 && (
        <button className="fs-more" onClick={onExpand} aria-expanded={false}>
          {t('Все шаги')} <ChevronDown size={16} />
        </button>
      )}
    </section>
  );
}
