/**
 * Привычки «бросить» — действия раздела: срыв с подтверждением и тостом «Вернуть».
 * Чистая логика — в quit.ts.
 */
import type { Habit, PlannerDay } from '../types';
import { toast } from '../store/appStore';
import { syncSoon } from '../tasks/sync';
import { confirmDialog } from '../ui/dialogs';
import { hapticSelect } from '../ui/haptics';
import { t } from '../i18n/index';
import { slipOn, withSlip } from './quit';

type UpdateDay = (ymd: string, fn: (d: PlannerDay) => PlannerDay) => void;

/**
 * Круглая кнопка «Срыв»: отметить срыв за день (после вопроса) или снять уже отмеченный.
 * Срыв обнуляет счётчик, рекорд остаётся; тост «Вернуть» отменяет.
 */
export async function slipFlow(h: Habit, date: string, today: string, day: PlannerDay | undefined, updateDay: UpdateDay): Promise<void> {
  if (date > today) return void toast(t('Отметить срыв заранее нельзя'));
  const mark = (on: boolean) => {
    updateDay(date, (d) => withSlip(d, h, on));
    if (date === today) syncSoon(1500);
  };
  if (slipOn(day, h)) {
    mark(false);
    hapticSelect();
    return void toast(t('Срыв убран'));
  }
  const ok = await confirmDialog(date === today ? t('Отметить срыв сегодня?') : t('Отметить срыв в этот день?'), t('Счётчик начнётся заново, рекорд сохранится.'), {
    okText: t('Отметить срыв'),
  });
  if (!ok) return;
  mark(true);
  hapticSelect();
  toast(t('«{name}»: срыв отмечен. Начнём заново — вы справитесь', { name: h.name }), { label: t('Вернуть'), run: () => mark(false) });
}
