/**
 * Вкладки и главное действие каждого раздела — отдельно от самих разделов: панель видна сразу, пока раздел ещё загружается.
 * Раздел берёт свои вкладки отсюда и добавляет к ним живое: какая открыта и что делать по нажатию (useSectionNav).
 * Подписи короткие: на телефоне шириной 360 под значком помещается около 10 букв.
 */
import { ArrowsLeftRight, CalendarDots, ChartDonut, ListBullets, PiggyBank, SquaresFour, SunHorizon, Wallet } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import type { View } from '../store/appStore';
import type { NavTab } from './types';

/** «Аналитика» — внутри «Обзора», долги, подписки и категории — внутри «Счетов» */
export type FinanceNav = 'overview' | 'ops' | 'budget' | 'more';
export const FINANCE_NAV: NavTab<FinanceNav>[] = [
  { id: 'overview', label: t('Обзор'), icon: ChartDonut },
  { id: 'ops', label: t('Операции'), icon: ArrowsLeftRight },
  { id: 'budget', label: t('Бюджет'), icon: PiggyBank },
  { id: 'more', label: t('Счета'), icon: Wallet },
];

/** На компьютере все списки задач и так видны колонкой слева — там эти вкладки не нужны */
export type TasksNav = 'today' | 'week' | 'lists' | 'matrix';
export const TASKS_NAV: NavTab<TasksNav>[] = [
  { id: 'today', label: t('Сегодня'), icon: SunHorizon, phoneOnly: true },
  { id: 'week', label: t('Ближайшие'), icon: CalendarDots, phoneOnly: true },
  { id: 'lists', label: t('Списки'), icon: ListBullets, phoneOnly: true },
  { id: 'matrix', label: t('Матрица'), icon: SquaresFour, phoneOnly: true },
];

/** Что показать в панели, пока раздел не открылся: вкладки и подпись главного действия */
export const CATALOG: Partial<Record<View, { tabs?: readonly NavTab[]; action?: string }>> = {
  finance: { tabs: FINANCE_NAV, action: t('Новая операция') },
  tasks: { tabs: TASKS_NAV, action: t('Новая задача') },
};
