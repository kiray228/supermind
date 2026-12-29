/**
 * Кнопки разделов на «Сегодня» (телефон): порядок, выбор и частота. Модуль чистый, тесты — tests/quickNav.test.ts.
 * Сам порядок: сначала разделы, которых нет в нижней панели, среди них — те, что открывают чаще.
 * Человек переставил кнопки — дальше порядок его.
 */
import { TAB_BLOCKS, type TabBlock } from '../store/phoneNav';
import { addDaysYmd } from '../utils/mapTasks';

export interface QuickPrefs {
  /** ряда нет */
  hide?: boolean;
  /** выключенные кнопки; незнакомые (из новой версии) не теряем */
  off: string[];
  /** свой порядок; пусто — подстраивается сам */
  order: string[];
}
export const QUICK_AUTO: QuickPrefs = { off: [], order: [] };

const words = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === 'string'))] : []);
export function parseQuick(raw: string | null): QuickPrefs {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<QuickPrefs> | null;
    if (!o || typeof o !== 'object') return QUICK_AUTO;
    return { ...(o.hide === true ? { hide: true } : {}), off: words(o.off), order: words(o.order) };
  } catch {
    return QUICK_AUTO;
  }
}
/** Настроек нет (всё само) — null: так и «По умолчанию» приходит на другие устройства */
export const quickRaw = (p: QuickPrefs): string | null => (p.hide || p.off.length || p.order.length ? JSON.stringify(p) : null);

/** Пока разделы ещё не открывали: от нужного каждый день к остальному. «Сегодня» здесь нет — мы на нём */
const START: TabBlock[] = ['tasks', 'calendar', 'habits', 'finance', 'goals', 'notes', 'home', 'focus', 'assistant', 'health', 'board', 'progress'];
const BLOCKS: TabBlock[] = [...START, ...TAB_BLOCKS.filter((x) => x !== 'today' && !START.includes(x))];

/** Сколько раз за день открывали раздел: день → раздел → число */
export type Uses = Record<string, Partial<Record<string, number>>>;
/** Дни старше этого не считаем и не храним */
export const USES_DAYS = 30;

export const isQuickBlock = (x: string): x is TabBlock => (BLOCKS as string[]).includes(x);

export function parseUses(raw: string | null): Uses {
  try {
    const o = JSON.parse(raw ?? 'null') as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !!v && typeof v === 'object')) as Uses;
  } catch {
    return {};
  }
}
export function countUse(uses: Uses, id: TabBlock, today: string): Uses {
  const since = addDaysYmd(today, -USES_DAYS);
  const kept = Object.fromEntries(Object.entries(uses).filter(([d]) => d >= since));
  return { ...kept, [today]: { ...kept[today], [id]: (Number(kept[today]?.[id]) || 0) + 1 } };
}

const DAY_MS = 86400000;
const daysAgo = (d: string, today: string) => Math.round((Date.parse(today) - Date.parse(d)) / DAY_MS);
/**
 * Частота: недавние дни весят больше (неделя назад — вдвое меньше), за день не больше пяти открытий.
 * Сегодняшние не входят: кнопки не прыгают под пальцем, порядок обновляется раз в сутки.
 */
export function scoreUses(uses: Uses, today: string): Partial<Record<TabBlock, number>> {
  const out: Partial<Record<TabBlock, number>> = {};
  for (const [d, map] of Object.entries(uses)) {
    const age = daysAgo(d, today);
    if (!(age > 0 && age <= USES_DAYS)) continue;
    for (const [id, n] of Object.entries(map)) if (isQuickBlock(id)) out[id] = (out[id] ?? 0) + Math.min(5, Number(n) || 0) * 0.5 ** (age / 7);
  }
  return out;
}

export interface QuickInput {
  prefs: QuickPrefs;
  /** нижняя панель */
  tabs: readonly TabBlock[];
  score?: Partial<Record<TabBlock, number>>;
  /** выбранное при знакомстве: пока не наберётся своей статистики */
  picks?: readonly string[];
}

/** Все разделы по порядку, вместе с выключенными (для настройки) */
export function quickOrder({ prefs, tabs, score = {}, picks = [] }: QuickInput): TabBlock[] {
  const at = (x: TabBlock) => (picks.includes(x) ? picks.indexOf(x) : picks.length);
  const auto = [...BLOCKS].sort((a, b) => +tabs.includes(a) - +tabs.includes(b) || (score[b] ?? 0) - (score[a] ?? 0) || at(a) - at(b) || BLOCKS.indexOf(a) - BLOCKS.indexOf(b));
  const own = prefs.order.filter(isQuickBlock);
  // раздел появился позже своего порядка — в конец
  return own.length ? [...own, ...auto.filter((x) => !own.includes(x))] : auto;
}
/** Кнопки ряда */
export const quickTiles = (q: QuickInput): TabBlock[] => (q.prefs.hide ? [] : quickOrder(q).filter((x) => !q.prefs.off.includes(x)));

/** Переставить на место левее (−1) или правее (+1) */
export function moveQuick(list: readonly TabBlock[], id: TabBlock, by: -1 | 1): TabBlock[] {
  const i = list.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
