/**
 * Верх экрана «Цели» — про эту неделю: семь дней с отметками и одна фраза, сколько сделано и что стоит.
 * Касание открывает обзор недели; в воскресенье и понедельник, если он ещё не пройден, строка сама приглашает.
 */
import { CalendarCheck, X } from '@phosphor-icons/react';
import { CaretRight } from '../../ui/dirIcons';
import { WD_SHORT_BY_DAY } from '../../habits/model';
import { daysBetween, mondayOf } from '../../tasks/model';
import { nw, t } from '../../i18n/index';
import { deadlineInfo, isReviewDay, reviewDue, weekMoves, type GoalsData, type TaskLookup } from '../model';
import { openReview, snoozeReview } from '../store';

export function WeekStrip({ data, look, today }: { data: GoalsData; look: TaskLookup; today: string }) {
  const active = data.goals.filter((g) => g.status === 'active');
  if (!active.length) return null;
  const { days, steps, stalled } = weekMoves(data, look, today);
  const now = daysBetween(mondayOf(today), today);
  const overdue = active.filter((g) => deadlineInfo(g, today).state === 'overdue').length;
  const invite = isReviewDay(today) && reviewDue(data, today);
  const title = steps ? t('На этой неделе: {steps}', { steps: nw(steps, 'шаг', 'шага', 'шагов') }) : t('На этой неделе пока без шагов');
  const note = [
    overdue ? nw(overdue, 'цель просрочена', 'цели просрочены', 'целей просрочено') : '',
    stalled ? nw(stalled, 'цель стоит', 'цели стоят', 'целей стоят') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="gl-week">
      <button type="button" className="gl-week-main" onClick={() => openReview(true)} aria-label={`${title}. ${note ? note + '. ' : ''}${t('Обзор недели')}`}>
        <span className="gl-week-days" aria-hidden="true">
          {days.map((n, i) => (
            <span key={i} className={'gl-week-day' + (n ? ' on' : '') + (i === now ? ' is-today' : '') + (i > now ? ' is-next' : '')}>
              <i>{n > 1 ? n : ''}</i>
              <small>{WD_SHORT_BY_DAY[(i + 1) % 7]}</small>
            </span>
          ))}
        </span>
        <span className="gl-week-x">
          <b className="ellipsis">{title}</b>
          <small className={'ellipsis' + (overdue || stalled ? ' is-warn' : '')}>{note || (steps ? t('Все цели движутся') : t('Отметьте шаг прямо в списке'))}</small>
        </span>
        <CaretRight className="gl-week-chev" size={14} weight="bold" />
      </button>
      {invite && (
        <div className="gl-week-invite">
          <button type="button" onClick={() => openReview(true)}>
            <CalendarCheck size={18} weight="duotone" />
            <span className="ellipsis">{t('Подвести итоги недели — пара минут')}</span>
          </button>
          <button type="button" className="gl-wheel-tip-x" onClick={() => snoozeReview()} aria-label={t('Напомнить позже')} title={t('Напомнить позже')}>
            <X size={15} weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
}
