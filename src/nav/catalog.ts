/**
 * Вкладки и главное действие каждого раздела — отдельно от самих разделов: панель видна сразу, пока раздел ещё загружается.
 * Раздел берёт свои вкладки отсюда и добавляет к ним живое: какая открыта и что делать по нажатию (useSectionNav).
 * Подписи короткие: на телефоне шириной 360 под значком помещается около 10 букв.
 */
import { ArrowsLeftRight, BookOpen, CalendarBlank, CalendarDots, Cards, ChartBar, ChartDonut, ChartPieSlice, Columns, FolderSimple, Graph, Heartbeat, Hourglass, ListBullets, ListChecks, Medal, Note as NoteIcon, NotePencil, PiggyBank, Planet, Rows, Sparkle, SquaresFour, Star, SunHorizon, Target, Timer, Trash, Trophy, Wallet } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import type { View } from '../store/appStore';
import type { FocusTab } from '../focus/tab';
import type { GoalsView } from '../goals/model';
import type { CalView } from '../views/Calendar';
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
  { id: 'today', label: t('Сегодня'), icon: SunHorizon, only: 'phone' },
  { id: 'week', label: t('Ближайшие'), icon: CalendarDots, only: 'phone' },
  { id: 'lists', label: t('Списки'), icon: ListBullets, only: 'phone' },
  { id: 'matrix', label: t('Матрица'), icon: SquaresFour, only: 'phone' },
];

export type GoalsNav = GoalsView | 'wheel';
export const GOALS_NAV: NavTab<GoalsNav>[] = [
  { id: 'active', label: t('Активные'), icon: Target },
  { id: 'areas', label: t('Сферы'), icon: SquaresFour },
  { id: 'done', label: t('Готово'), icon: Trophy },
  { id: 'wheel', label: t('Колесо'), icon: ChartPieSlice },
];

export type MapsNav = 'recent' | 'starred' | 'templates' | 'trash';
export const MAPS_NAV: NavTab<MapsNav>[] = [
  { id: 'recent', label: t('Карты'), icon: Graph },
  { id: 'starred', label: t('Избранные'), icon: Star },
  { id: 'templates', label: t('Шаблоны'), icon: Cards },
  { id: 'trash', label: t('Корзина'), icon: Trash },
];

export const CALENDAR_NAV: NavTab<CalView>[] = [
  { id: 'month', label: t('Месяц'), icon: CalendarBlank },
  { id: 'week', label: t('Неделя'), icon: CalendarDots },
  { id: '3day', label: t('3 дня'), icon: Columns },
  { id: 'day', label: t('День'), icon: Rows },
  { id: 'agenda', label: t('Список'), icon: ListBullets },
];

/** На компьютере папки и так видны колонкой слева. «Дневник» — заметки дня */
export type NotesNav = 'all' | 'folders' | 'daily';
export const NOTES_NAV: NavTab<NotesNav>[] = [
  { id: 'all', label: t('Записи'), icon: NoteIcon, only: 'phone' },
  { id: 'folders', label: t('Папки'), icon: FolderSimple, only: 'phone' },
  { id: 'daily', label: t('Дневник'), icon: NotePencil, only: 'phone' },
];

/** «Дневник» — настроение и записи дня: на компьютере они и так рядом с привычками */
export type HabitsNav = 'day' | 'journal' | 'mine' | 'library';
export const HABITS_NAV: NavTab<HabitsNav>[] = [
  { id: 'day', label: t('Сегодня'), icon: SunHorizon },
  { id: 'journal', label: t('Дневник'), icon: NotePencil, only: 'phone' },
  { id: 'mine', label: t('Мои'), icon: ListChecks },
  { id: 'library', label: t('Библиотека'), icon: Sparkle },
];

export const FOCUS_NAV: NavTab<FocusTab>[] = [
  { id: 'pomo', label: t('Таймер'), icon: Timer },
  { id: 'galaxy', label: t('Галактика'), icon: Planet },
  { id: 'stats', label: t('Статистика'), icon: ChartBar },
  { id: 'countdown', label: t('Отсчёт'), icon: Hourglass },
];

export type ProgressNav = 'overview' | 'activity' | 'awards' | 'rules';
export const PROGRESS_NAV: NavTab<ProgressNav>[] = [
  { id: 'overview', label: t('Обзор'), icon: Trophy },
  { id: 'activity', label: t('Активность'), icon: ChartBar },
  { id: 'awards', label: t('Награды'), icon: Medal },
  { id: 'rules', label: t('Правила'), icon: BookOpen },
];

/** «Библиотека» — готовые привычки про здоровье и спорт */
export type HealthNav = 'today' | 'library';
export const HEALTH_NAV: NavTab<HealthNav>[] = [
  { id: 'today', label: t('Сегодня'), icon: Heartbeat },
  { id: 'library', label: t('Библиотека'), icon: Sparkle },
];

/** Что показать в панели, пока раздел не открылся: вкладки и подпись главного действия */
export const CATALOG: Partial<Record<View, { tabs?: readonly NavTab[]; action?: string }>> = {
  finance: { tabs: FINANCE_NAV, action: t('Новая операция') },
  tasks: { tabs: TASKS_NAV, action: t('Новая задача') },
  home: { tabs: MAPS_NAV, action: t('Новая карта') },
  habits: { tabs: HABITS_NAV, action: t('Новая привычка') },
  notes: { tabs: NOTES_NAV, action: t('Новая заметка') },
  calendar: { tabs: CALENDAR_NAV, action: t('Новая задача или событие') },
  goals: { tabs: GOALS_NAV, action: t('Новая цель') },
  focus: { tabs: FOCUS_NAV },
  health: { tabs: HEALTH_NAV, action: t('Новая привычка') },
  progress: { tabs: PROGRESS_NAV },
  board: { action: t('Добавить карточку') },
};
