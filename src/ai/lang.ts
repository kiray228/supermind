/**
 * Язык ответа ИИ = язык интерфейса (русский, английский, казахский, испанский и ещё 16 — см. i18n/more.ts).
 * Подсказки ИИ в коде написаны по-русски, поэтому в не-русском интерфейсе модель сама тянется отвечать по-русски
 * (особенно когда и данные — подписи вроде «Задачи на сегодня» — русские). Здесь — слова для подсказок и правило,
 * которое streamText дописывает в конец системной подсказки.
 * Модуль без зависимостей от магазина и SDK: его можно звать из тестов под Node.
 */
import { lang as uiLang, type Lang } from '../i18n/index';
import { MORE, type MoreCode } from '../i18n/more';

/** Шестнадцать языков из more.ts по-русски: [«немецкий», «на немецком языке»] */
const MORE_RU: Record<MoreCode, [string, string]> = {
  zh: ['китайский', 'на китайском языке'],
  ja: ['японский', 'на японском языке'],
  ko: ['корейский', 'на корейском языке'],
  de: ['немецкий', 'на немецком языке'],
  fr: ['французский', 'на французском языке'],
  pt: ['португальский', 'на португальском языке'],
  it: ['итальянский', 'на итальянском языке'],
  tr: ['турецкий', 'на турецком языке'],
  ar: ['арабский', 'на арабском языке'],
  hi: ['хинди', 'на языке хинди'],
  id: ['индонезийский', 'на индонезийском языке'],
  vi: ['вьетнамский', 'на вьетнамском языке'],
  th: ['тайский', 'на тайском языке'],
  pl: ['польский', 'на польском языке'],
  uk: ['украинский', 'на украинском языке'],
  nl: ['нидерландский', 'на нидерландском языке'],
};
const moreCodes = Object.keys(MORE) as MoreCode[];

/** Название языка по-английски — для англоязычных подсказок и правила */
export const LANG_NAME = {
  ru: 'Russian',
  en: 'English',
  kk: 'Kazakh',
  es: 'Spanish',
  ...Object.fromEntries(moreCodes.map((c) => [c, MORE[c].en])),
} as Record<Lang, string>;

/** Название языка в русской подсказке: «русский», «английский»… */
export const LANG_RU = {
  ru: 'русский',
  en: 'английский',
  kk: 'казахский',
  es: 'испанский',
  ...Object.fromEntries(moreCodes.map((c) => [c, MORE_RU[c][0]])),
} as Record<Lang, string>;

const IN_LANG = {
  ru: 'на русском языке',
  en: 'на английском языке',
  kk: 'на казахском языке',
  es: 'на испанском языке',
  ...Object.fromEntries(moreCodes.map((c) => [c, MORE_RU[c][1]])),
} as Record<Lang, string>;

/** Для русской подсказки: «на русском языке», «на английском языке»… */
export const inLang = (l: Lang = uiLang): string => IN_LANG[l];

/**
 * Правило языка ответа для любого интерфейса, кроме русского (для русского — пусто).
 * Прямо говорит, что оно главнее русских «пиши по-русски / по умолчанию русский» в подсказке и что русские подписи
 * в данных — от приложения, а не язык пользователя. Исключения: пользователь просит другой язык (перевод),
 * подсказка велит держать язык содержимого (карта, заметка, цель), пользователь сам пишет в чате на другом языке.
 */
export function answerLangRule(l: Lang = uiLang): string {
  if (l === 'ru') return '';
  const name = LANG_NAME[l];
  return `\n\nANSWER LANGUAGE: ${name}. The user's app is in ${name}: write every human-readable part of your answer (sentences, titles, steps, headings, explanations, advice) in ${name}.
This rule overrides any instruction above that asks for Russian or defaults to Russian (such as «по-русски», «на русском», «по умолчанию русский»): those words were written for the Russian version of the app.
Russian headings and labels inside the provided data are added by the app automatically and do not show the user's language. Keep the names of the user's own items (tasks, habits, notes, goals, accounts) as they are written.
Use another language only when the request explicitly asks for one (for example, a translation), when the instructions above say to keep the language of the user's own content (a map, a note, a goal, a task) and that content is clearly in another language, or when the user types their own chat message in another language.
Keep the requested output format exactly: JSON keys, field names, line prefixes and markers must stay character-for-character as specified above, even if they are in Russian.`;
}
