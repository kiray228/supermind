/**
 * Вопросы для дневника: утром, днём и вечером. Подборка зависит только от даты — в один день вопросы те же,
 * на следующий — другие. Чистый модуль: строки через t(), чтобы английский пользователь получил английский вопрос.
 */
import { t } from '../i18n/index';

export type PromptPart = 'morning' | 'day' | 'evening';

const MORNING = [
  t('Что сделает этот день хорошим?'),
  t('Главное на сегодня — …'),
  t('За что я благодарен этим утром?'),
  t('Как я хочу себя чувствовать к вечеру?'),
  t('Какое одно дело сделает остальные проще?'),
  t('Что может помешать сегодня и что я с этим сделаю?'),
  t('Что я сделаю сегодня для себя?'),
  t('Кому сегодня стоит написать или позвонить?'),
  t('Что я не буду откладывать сегодня?'),
  t('Чего я жду от этого дня?'),
];

const DAY = [
  t('Как я сейчас? Что чувствую?'),
  t('Что уже получилось сегодня?'),
  t('Что отвлекает меня больше всего?'),
  t('Что стоит успеть до конца дня?'),
  t('Какая мелочь сегодня порадовала?'),
  t('Нужен ли мне перерыв и какой?'),
  t('Что помогло мне сегодня сосредоточиться?'),
  t('О чём я думаю чаще всего сегодня?'),
];

const EVENING = [
  t('Что сегодня получилось?'),
  t('Чему я сегодня научился?'),
  t('Что сделаю завтра иначе?'),
  t('Кто сделал мой день лучше?'),
  t('Какой момент дня хочу запомнить?'),
  t('Чем я сегодня горжусь?'),
  t('Что отняло больше сил, чем стоило?'),
  t('Что осталось незавершённым и можно ли это отпустить?'),
  t('Что я сделал сегодня для себя?'),
  t('Что главное на завтра?'),
];

/** Все вопросы набора (копия) */
export const promptSet = (part: PromptPart): string[] => [...(part === 'morning' ? MORNING : part === 'evening' ? EVENING : DAY)];

/** Часть дня: до 12:00 — утро, с 17:00 — вечер, между ними — день */
export function partOfDay(date: Date = new Date()): PromptPart {
  const h = date.getHours();
  return h < 12 ? 'morning' : h >= 17 ? 'evening' : 'day';
}

const dayNumber = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y || 1970, (m || 1) - 1, d || 1) / 86400000);
};

/**
 * n вопросов набора для даты (без повторов). Окно сдвигается на n каждый день,
 * поэтому соседние дни не совпадают, а один и тот же день всегда даёт те же вопросы.
 */
export function promptsFor(part: PromptPart, ymd: string, n = 3): string[] {
  const set = promptSet(part);
  const k = Math.max(0, Math.min(n, set.length));
  const start = (((dayNumber(ymd) * k) % set.length) + set.length) % set.length;
  return Array.from({ length: k }, (_, i) => set[(start + i) % set.length]);
}

/** «За что я благодарен сегодня:» — заголовок списка благодарностей */
export const gratitudeTitle = () => t('За что я благодарен сегодня:');
/** Текст благодарностей для вставки: заголовок и три пустых пункта */
export const gratitudeText = () => `${gratitudeTitle()}\n1. \n2. \n3. `;

export interface Inserted {
  text: string;
  /** где поставить курсор */
  caret: number;
}

/**
 * Добавить вопрос в текст дня: с новой строки (после пустой), ниже — строка для ответа, курсор в конце.
 * Пустой текст — просто вопрос.
 */
export function insertPrompt(text: string, prompt: string): Inserted {
  const base = text.replace(/\s+$/, '');
  const out = (base ? `${base}\n\n` : '') + `${prompt}\n`;
  return { text: out, caret: out.length };
}

/** Добавить «3 благодарности»: курсор сразу после «1. » */
export function insertGratitude(text: string): Inserted {
  const base = text.replace(/\s+$/, '');
  const head = (base ? `${base}\n\n` : '') + `${gratitudeTitle()}\n1. `;
  const out = (base ? `${base}\n\n` : '') + gratitudeText();
  return { text: out, caret: head.length };
}

/** Вопросы для подсказок под полем: ещё не заданные в тексте, не больше max */
export function promptChips(part: PromptPart, ymd: string, text: string, max = 2): string[] {
  const pool = promptsFor(part, ymd, 6);
  return pool.filter((p) => !text.includes(p)).slice(0, max);
}
