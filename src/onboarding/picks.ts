/**
 * «С чего начнём?» — первый экран знакомства: польза словами, а не названия разделов.
 * Первый выбор задаёт первое дело, все выбранные встают в нижнюю панель. Модуль чистый, тесты — tests/onboarding164.test.ts.
 */
import { TAB_SLOTS, tabsFromInterests, type TabBlock } from '../store/phoneNav';
import { t } from '../i18n/index';
import { lsGet, lsSet } from './state';

/** Раздел, с которого можно начать: у каждого есть своё первое дело (DeedForm.tsx) */
export type Interest = 'tasks' | 'finance' | 'habits' | 'goals' | 'home' | 'notes';

export const INTERESTS: { id: Interest; title: string }[] = [
  { id: 'tasks', title: t('Не забывать дела') },
  { id: 'finance', title: t('Следить за деньгами') },
  { id: 'habits', title: t('Завести привычку') },
  { id: 'goals', title: t('Дойти до цели') },
  { id: 'home', title: t('Разложить мысли на карте') },
  { id: 'notes', title: t('Записывать идеи') },
];
const IDS = INTERESTS.map((x) => x.id);

export const PICK_MAX = 3;

/** Нажатие по плитке. Выбраны уже три — лишнее нажатие ничего не меняет: молча заменять чужой выбор нельзя */
export const togglePick = (picks: Interest[], id: Interest): Interest[] =>
  picks.includes(id) ? picks.filter((x) => x !== id) : picks.length < PICK_MAX ? [...picks, id] : picks;

/**
 * Нижняя панель по выбору. «Сегодня» остаётся первой: на ней план дня и «Первые шаги». Если все не помещаются,
 * первыми уступают «Задачи» — дела дня и так на «Сегодня»; что не поместилось, стоит первым в кнопках «Сегодня».
 */
export function panelFor(picks: Interest[]): TabBlock[] {
  const fit = picks.length > TAB_SLOTS - 1 ? picks.filter((x) => x !== 'tasks') : picks;
  return tabsFromInterests(fit);
}

const PICKS_KEY = 'sm-first-picks';
export const savePicks = (picks: Interest[]) => lsSet(PICKS_KEY, picks.join(','));
/** Выбранное при знакомстве на этом устройстве (по нему — порядок «Первых шагов» и кнопок «Сегодня») */
export const readPicks = (): Interest[] => parsePicks(lsGet(PICKS_KEY));
export const parsePicks = (raw: string | null): Interest[] => [...new Set((raw ?? '').split(','))].filter((x): x is Interest => (IDS as string[]).includes(x)).slice(0, PICK_MAX);
