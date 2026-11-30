/** Карточка «Первые шаги» (экран «Сегодня»): чек-лист первой недели, отметки — из данных */
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import type { FirstStepsCardData } from './useFirstSteps';
import { t } from '../i18n/index';
import './onboarding.css';

/** compact — только заголовок и полоса: рядом уже есть кнопки с теми же действиями */
export function FirstSteps({ data, compact, onExpand }: { data: FirstStepsCardData; compact: boolean; onExpand: () => void }) {
  const { steps, done, dismiss, pick } = data;
  return (
    <section className="card fs-card" aria-label={t('Первые шаги')}>
      <div className="fs-head">
        <div className="grow">
          <div className="fs-title">{t('Первые шаги')}</div>
          <div className="fs-sub">
            {t('{done} из {total} — освоитесь за пару минут', { done, total: steps.length })}
          </div>
        </div>
        <button className="icon-btn fs-close" onClick={dismiss} aria-label={t('Скрыть «Первые шаги»')} title={t('Скрыть')}>
          <X size={18} />
        </button>
      </div>
      <div className="fs-bar" aria-hidden>
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      {compact ? (
        <button className="fs-more" onClick={onExpand} aria-expanded={false}>
          {t('Показать шаги')} <ChevronDown size={16} />
        </button>
      ) : (
        <ul className="fs-list">
          {steps.map((s) => (
            <li key={s.id}>
              <button className={`fs-step${s.done ? ' done' : ''}`} onClick={() => void pick(s)} disabled={s.done}>
                <span className="fs-check" aria-hidden>
                  {s.done && <Check size={13} strokeWidth={3} />}
                </span>
                <span className="fs-text">
                  <b>{s.title}</b>
                  {!s.done && <small>{s.hint}</small>}
                </span>
                {!s.done && <ChevronRight size={16} className="fs-chev" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
