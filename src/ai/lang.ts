/**
 * Язык ответа ИИ = язык интерфейса (ru/en/kk/es).
 * Подсказки ИИ в коде написаны по-русски, поэтому в не-русском интерфейсе модель сама тянется отвечать по-русски
 * (особенно когда и данные — подписи вроде «Задачи на сегодня» — русские). Здесь — слова для подсказок и правило,
 * которое streamText дописывает в конец системной подсказки.
 * Модуль без зависимостей от магазина и SDK: его можно звать из тестов под Node.
 */
import { lang as uiLang, type Lang } from '../i18n/index';

/** Название языка по-английски — для англоязычных подсказок и правила */
export const LANG_NAME: Record<Lang, string> = { ru: 'Russian', en: 'English', kk: 'Kazakh', es: 'Spanish' };

/** Название языка в русской подсказке: «русский», «английский»… */
export const LANG_RU: Record<Lang, string> = { ru: 'русский', en: 'английский', kk: 'казахский', es: 'испанский' };

const PREP: Record<Lang, string> = { ru: 'русском', en: 'английском', kk: 'казахском', es: 'испанском' };

/** Для русской подсказки: «на русском языке», «на английском языке»… */
export const inLang = (l: Lang = uiLang): string => `на ${PREP[l]} языке`;

/**
 * Правило языка ответа для английского, казахского и испанского интерфейса (для русского — пусто).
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
