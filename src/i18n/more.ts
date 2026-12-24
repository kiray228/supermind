/**
 * Языки, у которых весь словарь — один файл src/i18n/lang/<код>.json (русский, английский, казахский и испанский — словарями по разделам).
 * Новый язык: строка здесь + файл словаря (scripts/i18n-more.mjs) + коды в Lang.java и WidgetLang.swift.
 */
export interface MoreLang {
  /** название на самом языке — в Настройках */
  label: string;
  /** по-английски — для ИИ */
  en: string;
  /** код для речи, документов и сортировки */
  tag: string;
  /** локаль дат и чисел, если отличается от tag: цифры — европейские, календарь — григорианский, время — 24 часа, как во всём приложении */
  locale?: string;
  /** какой язык системы подходит */
  match: RegExp;
  /** валюта новых данных */
  cur: string;
  /** письмо справа налево */
  rtl?: boolean;
  /** названия месяцев и дней недели пишутся с большой буквы и внутри фразы */
  caps?: boolean;
  /** заголовок вкладки */
  title: string;
}

export const MORE = {
  zh: { label: '简体中文', en: 'Simplified Chinese', tag: 'zh-CN', match: /^zh\b/i, cur: 'CNY', title: 'SuperMind — 思维导图、任务与日程' },
  ja: { label: '日本語', en: 'Japanese', tag: 'ja-JP', match: /^ja\b/i, cur: 'JPY', title: 'SuperMind — マインドマップ・タスク・予定' },
  ko: { label: '한국어', en: 'Korean', tag: 'ko-KR', locale: 'ko-KR-u-hc-h23', match: /^ko\b/i, cur: 'KRW', title: 'SuperMind — 마인드맵, 할 일, 플래너' },
  de: { label: 'Deutsch', en: 'German', tag: 'de-DE', match: /^de\b/i, cur: 'EUR', caps: true, title: 'SuperMind — Mindmaps, Aufgaben und Planer' },
  fr: { label: 'Français', en: 'French', tag: 'fr-FR', match: /^fr\b/i, cur: 'EUR', title: 'SuperMind — cartes mentales, tâches et agenda' },
  pt: { label: 'Português (Brasil)', en: 'Brazilian Portuguese', tag: 'pt-BR', match: /^pt\b/i, cur: 'BRL', title: 'SuperMind — mapas mentais, tarefas e agenda' },
  it: { label: 'Italiano', en: 'Italian', tag: 'it-IT', match: /^it\b/i, cur: 'EUR', title: 'SuperMind — mappe mentali, attività e agenda' },
  tr: { label: 'Türkçe', en: 'Turkish', tag: 'tr-TR', match: /^tr\b/i, cur: 'TRY', caps: true, title: 'SuperMind — zihin haritaları, görevler ve planlayıcı' },
  ar: { label: 'العربية', en: 'Arabic', tag: 'ar-SA', locale: 'ar-u-ca-gregory-hc-h23-nu-latn', match: /^ar\b/i, cur: 'SAR', rtl: true, title: 'SuperMind — خرائط ذهنية ومهام ومخطط' },
  hi: { label: 'हिन्दी', en: 'Hindi', tag: 'hi-IN', locale: 'hi-IN-u-hc-h23-nu-latn', match: /^hi\b/i, cur: 'INR', title: 'SuperMind — माइंड मैप, टास्क और प्लानर' },
  id: { label: 'Bahasa Indonesia', en: 'Indonesian', tag: 'id-ID', match: /^(id|in)\b/i, cur: 'IDR', caps: true, title: 'SuperMind — peta pikiran, tugas, dan agenda' },
  vi: { label: 'Tiếng Việt', en: 'Vietnamese', tag: 'vi-VN', match: /^vi\b/i, cur: 'VND', title: 'SuperMind — sơ đồ tư duy, công việc và lịch' },
  th: { label: 'ไทย', en: 'Thai', tag: 'th-TH', locale: 'th-TH-u-ca-gregory-nu-latn', match: /^th\b/i, cur: 'THB', title: 'SuperMind — แผนผังความคิด งาน และแพลนเนอร์' },
  pl: { label: 'Polski', en: 'Polish', tag: 'pl-PL', match: /^pl\b/i, cur: 'PLN', title: 'SuperMind — mapy myśli, zadania i planer' },
  uk: { label: 'Українська', en: 'Ukrainian', tag: 'uk-UA', match: /^uk\b/i, cur: 'UAH', title: 'SuperMind — інтелект-карти, завдання й планер' },
  nl: { label: 'Nederlands', en: 'Dutch', tag: 'nl-NL', match: /^nl\b/i, cur: 'EUR', title: 'SuperMind — mindmaps, taken en planner' },
} satisfies Record<string, MoreLang>;

export type MoreCode = keyof typeof MORE;
export const MORE_CODES = Object.keys(MORE) as MoreCode[];
export const isMoreCode = (s: unknown): s is MoreCode => typeof s === 'string' && Object.prototype.hasOwnProperty.call(MORE, s);
export const moreOf = (tag: string): MoreCode | undefined => MORE_CODES.find((c) => MORE[c].match.test(tag));

/** Порядок форм в словаре: «одна|много», «одна|несколько|много» (польский, украинский), шесть форм арабского */
const FORMS: Record<number, readonly Intl.LDMLPluralRule[]> = {
  2: ['one', 'other'],
  3: ['one', 'few', 'many'],
  6: ['zero', 'one', 'two', 'few', 'many', 'other'],
};
/** Форма слова для числа n по записи словаря «a|b|c» */
export function pickForm(forms: readonly string[], rule: Intl.LDMLPluralRule): string {
  const order = FORMS[forms.length];
  if (!order) return forms[0];
  const i = order.indexOf(rule);
  return forms[i >= 0 ? i : forms.length - 1];
}
