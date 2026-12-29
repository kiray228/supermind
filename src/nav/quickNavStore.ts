/**
 * Кнопки разделов на «Сегодня»: что хранится. Настройка — общая для устройств (sharedPrefs.ts),
 * а сколько раз открывали разделы, остаётся на этом телефоне и никуда не отправляется.
 */
import { create } from 'zustand';
import { readPicks } from '../onboarding/picks';
import { lsGet, lsSet, ONBOARDED_KEY } from '../onboarding/state';
import { useApp } from '../store/appStore';
import { shareLocal } from '../store/sharedPrefs';
import { toYmd, todayYmd } from '../utils/mapTasks';
import { countUse, isQuickBlock, parseQuick, parseUses, quickRaw, scoreUses, type QuickInput, type QuickPrefs } from './quickNav';

const PREFS = 'sm-quick-nav';
const USES = 'sm-nav-uses';

export const useQuickNav = create<{ prefs: QuickPrefs }>(() => ({ prefs: parseQuick(lsGet(PREFS)) }));

export function setQuickNav(patch: Partial<QuickPrefs>): void {
  const prefs = { ...useQuickNav.getState().prefs, ...patch };
  useQuickNav.setState({ prefs });
  const raw = quickRaw(prefs);
  try {
    if (raw) localStorage.setItem(PREFS, raw);
    else localStorage.removeItem(PREFS);
  } catch {
    /* без хранилища настройка живёт до перезапуска */
  }
  void shareLocal(PREFS);
}

/** Данные для порядка кнопок на этот день */
export const quickInput = (prefs: QuickPrefs, tabs: QuickInput['tabs'], today: string): QuickInput => ({ prefs, tabs, score: scoreUses(parseUses(lsGet(USES)), today), picks: readPicks() });

/** Знакомство было сегодня: в первый день ряда нет — на экране и так первое дело и «Первые шаги» */
export function firstDay(today: string): boolean {
  const at = Number(lsGet(ONBOARDED_KEY));
  return at > 0 && toYmd(new Date(at)) === today;
}

if (typeof window !== 'undefined') {
  // кнопки настроили на другом устройстве
  window.addEventListener('sm-prefs-changed', () => useQuickNav.setState({ prefs: parseQuick(lsGet(PREFS)) }));
  useApp.subscribe((s, prev) => {
    if (s.view !== prev.view && isQuickBlock(s.view)) lsSet(USES, JSON.stringify(countUse(parseUses(lsGet(USES)), s.view, todayYmd())));
  });
}
