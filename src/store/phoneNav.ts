/**
 * Телефон: вкладки главной панели и куда раздел возвращает «Главная» (без зависимостей — проверяется тестами).
 * Панель: три раздела на выбор пользователя · (микрофон посередине) · «Ещё» (всегда последняя).
 */
import type { View } from './appStore';
import { t } from '../i18n/index';

/** Разделы, которые можно поставить в нижнюю панель. «Сегодня» — блок: в нём сразу несколько функций */
export type TabBlock = 'today' | 'home' | 'notes' | 'tasks' | 'board' | 'calendar' | 'habits' | 'health' | 'finance' | 'goals' | 'focus' | 'assistant' | 'progress';
export type PhoneTab = TabBlock | 'more';

export const TAB_BLOCKS: TabBlock[] = ['today', 'home', 'notes', 'tasks', 'board', 'calendar', 'habits', 'health', 'finance', 'goals', 'focus', 'assistant', 'progress'];
/** Сколько разделов выбирает пользователь (плюс микрофон и «Ещё») */
export const TAB_SLOTS = 3;
export const DEFAULT_TABS: TabBlock[] = ['today', 'home', 'finance'];

/** Подписи: на вкладке и плитке — коротко; title — в настройке панели и для диктора */
export const TAB_INFO: Record<PhoneTab, { label: string; title: string; hint: string }> = {
  today: { label: t('Сегодня'), title: t('Сегодня'), hint: t('Задачи, привычки, календарь и траты дня') },
  home: { label: t('Карты'), title: t('Карты'), hint: t('Интеллект-карты') },
  notes: { label: t('Заметки'), title: t('Заметки'), hint: t('Заметки, папки и шаблоны') },
  tasks: { label: t('Задачи'), title: t('Задачи'), hint: t('Все задачи и списки') },
  board: { label: t('Доска'), title: t('Доска'), hint: t('Канбан: карточки и задачи из карт') },
  calendar: { label: t('Календарь'), title: t('Календарь'), hint: t('События, задачи и привычки по дням') },
  habits: { label: t('Привычки'), title: t('Привычки'), hint: t('Привычки, настроение и дневник') },
  health: { label: t('Здоровье'), title: t('Здоровье и спорт'), hint: t('Спорт, сон, вода и здоровые привычки') },
  finance: { label: t('Финансы'), title: t('Финансы'), hint: t('Счета, бюджет и траты') },
  goals: { label: t('Цели'), title: t('Цели'), hint: t('Цели, этапы и накопления') },
  focus: { label: t('Фокус'), title: t('Фокус'), hint: t('Помодоро, секундомер, отсчёты') },
  assistant: { label: t('ИИ'), title: t('ИИ-ассистент'), hint: t('Сводка дня и чат') },
  progress: { label: t('Прогресс'), title: t('Прогресс'), hint: t('Уровень, серия, достижения') },
  more: { label: t('Ещё'), title: t('Ещё'), hint: t('Остальные разделы и настройки') },
};

const isBlock = (x: unknown): x is TabBlock => typeof x === 'string' && (TAB_BLOCKS as string[]).includes(x);

/** Ровно TAB_SLOTS разных разделов: неизвестное и повторы — убрать, не хватает — дополнить по умолчанию */
export function normTabs(x: unknown): TabBlock[] {
  const out: TabBlock[] = [];
  for (const t of Array.isArray(x) ? x : []) if (isBlock(t) && !out.includes(t)) out.push(t);
  for (const t of [...DEFAULT_TABS, ...TAB_BLOCKS]) {
    if (out.length >= TAB_SLOTS) break;
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, TAB_SLOTS);
}

/**
 * Главные экраны — с главной панелью внизу: «Сегодня» (если стоит в ней) и «Ещё».
 * Все остальные разделы открываются как отдельное приложение, со своей панелью (src/nav).
 */
export const isHub = (v: View, tabs: TabBlock[] = DEFAULT_TABS): v is PhoneTab => v === 'more' || (v === 'today' && tabs.includes('today'));

/** Куда ведёт «Главная», если раздел открыт не с главного экрана (приложение запустили сразу в нём) */
export const defaultHub = (tabs: TabBlock[] = DEFAULT_TABS): PhoneTab => (tabs.includes('today') ? 'today' : 'more');

/**
 * Главный экран, к которому ведёт «Главная» после перехода cur → view: раздел помнит, откуда пришли
 * (Финансы с «Сегодня» — назад на «Сегодня», из «Ещё» — в «Ещё»); переход между разделами её не меняет.
 */
export function nextBackTab(cur: View, view: View, prev: PhoneTab | null, tabs: TabBlock[] = DEFAULT_TABS): PhoneTab | null {
  if (isHub(view, tabs)) return null;
  if (isHub(cur, tabs)) return cur;
  return prev;
}

/** Разделы для «Ещё»: всё, чего нет в панели (по порядку каталога) */
export const moreBlocks = (tabs: TabBlock[]): TabBlock[] => TAB_BLOCKS.filter((t) => !tabs.includes(t));

/**
 * Панель по ответу «что для вас важно» при первом запуске: «Сегодня» первым,
 * затем выбранное (в порядке выбора), остальное — по умолчанию.
 */
export function tabsFromInterests(picked: TabBlock[]): TabBlock[] {
  return normTabs(['today', ...picked.filter((t) => t !== 'today')]);
}

/**
 * Панель, сохранённая до 1.59: вкладку «Мозг» (второй мозг убран) занимают «Финансы»;
 * если «Финансы» уже стоят — место займёт следующий раздел по умолчанию. Заметки остаются в «Ещё».
 */
export function migrateBrainTab(x: unknown): TabBlock[] {
  const list = Array.isArray(x) ? x : [];
  return normTabs(list.includes('finance') ? list.filter((t) => t !== 'notes') : list.map((t) => (t === 'notes' ? 'finance' : t)));
}
