/** «План на год» снаружи листа: приглашение на «Сегодня» и строка в «Целях» */
import { X } from '@phosphor-icons/react';
import { CaretRight } from '../ui/dirIcons';
import { useTaskLookup } from '../goals/ui/parts';
import { useFinance } from '../finance/store';
import type { GoalsData } from '../goals/model';
import { nw, t } from '../i18n/index';
import { openYearPlan } from './openers';
import { inSeason, isDraft, planOf, planRows, planScore, planYear } from './plan';
import { dismissInvite } from './state';
import type { YearInvite } from './useYear';
import { YearMark } from './YearMark';
import '../ritual/ritual.css';
import './year.css';

/** Карточка-приглашение. Крестик убирает её насовсем (в «Целях» вход остаётся) */
export function YearCard({ invite }: { invite: YearInvite }) {
  const { year, draft } = invite;
  return (
    <section className="td-card rt-card yp-card">
      <button type="button" className="rt-card-main" onClick={() => void openYearPlan(year)}>
        <YearMark />
        <span className="rt-card-x">
          <b>{draft ? t('Продолжить план на {y}', { y: year }) : t('План на {y}', { y: year })}</b>
          <small>{draft ? t('Черновик ждёт там, где вы остановились') : t('Три цели, первые шаги и красивая картинка. 2 минуты')}</small>
        </span>
        <CaretRight size={16} weight="bold" className="rt-card-chev" aria-hidden="true" />
      </button>
      <button type="button" className="icon-btn rt-card-close" aria-label={t('Больше не показывать')} onClick={() => dismissInvite(year)}>
        <X size={16} weight="bold" />
      </button>
    </section>
  );
}

/** Строка: заголовок, под ним итог или зачем это */
function Row({ year, title, sub }: { year: number; title: string; sub: string }) {
  return (
    <button type="button" className="yp-row" onClick={() => void openYearPlan(year)}>
      <YearMark size={36} />
      <span className="yp-row-x">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      <CaretRight size={14} weight="bold" className="yp-row-chev" aria-hidden="true" />
    </button>
  );
}

/**
 * «Цели»: готовый план — итог сверху, открывает картинку. Плана нет: в сезон приглашение тоже сверху,
 * в остальное время — под списком, где живут редкие вещи. В декабре рядом стоят этот год и следующий.
 */
export function YearRows({ data, today, place }: { data: GoalsData; today: string; place: 'top' | 'bottom' }) {
  const look = useTaskLookup();
  // копилки считаются по остатку счёта
  useFinance((s) => (data.goals.some((g) => g.mode === 'savings') ? s.data : null));
  const next = planYear(today);
  const now = Number(today.slice(0, 4));
  const years = [...new Set([now, next])];
  const rows = years.flatMap((year) => {
    const p = planOf(data, year);
    if (p?.doneAt) {
      if (place !== 'top') return [];
      const { n, pct } = planScore(planRows(p, data.goals, look));
      return [<Row key={year} year={year} title={t('План на {y}', { y: year })} sub={n ? `${nw(n, 'цель', 'цели', 'целей')} · ${pct}%` : t('Целей в плане не осталось. Добавьте новые')} />];
    }
    if (year !== next || (place === 'top') !== inSeason(today)) return [];
    const draft = isDraft(p);
    return [<Row key={year} year={year} title={draft ? t('Продолжить план на {y}', { y: year }) : t('План на {y}', { y: year })} sub={draft ? t('Черновик ждёт там, где вы остановились') : t('Три цели, первые шаги и красивая картинка')} />];
  });
  return rows.length ? <div className="yp-rows">{rows}</div> : null;
}
