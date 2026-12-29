/**
 * Название, если человек его не написал: задачу можно отправить сразу, а назвать потом — в её окне.
 * Такое название при касании выделяется целиком (TaskDetail): новое пишется поверх, стирать не нужно.
 */
import { t } from '../i18n/index';

export function autoTitle(o: { event?: boolean; alarm?: boolean } = {}): string {
  if (o.event) return t('Новое событие');
  return o.alarm ? t('Будильник') : t('Новая задача');
}

export const isAutoTitle = (s: string) => [autoTitle(), autoTitle({ event: true }), autoTitle({ alarm: true })].includes(s.trim());
