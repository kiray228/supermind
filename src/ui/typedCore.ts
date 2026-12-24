/** Правила для набранного, но не сохранённого текста (typed.ts) — без страницы, для тестов */

/** короче — не жалко набрать заново */
export const MIN = 3;
/** вернулись позже — текст уже не к месту */
const KEEP = 60 * 60_000;

export interface Typed {
  at: number;
  /** поле → текст */
  f: Record<string, string>;
}

export function parseTyped(raw: string | null, now: number): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? 'null') as Typed | null;
    if (!v || !Number.isFinite(v.at) || now - v.at > KEEP || v.at > now + 60_000 || !v.f || typeof v.f !== 'object') return {};
    return Object.fromEntries(Object.entries(v.f).filter(([k, s]) => k && typeof s === 'string' && s.trim().length >= MIN));
  } catch {
    return {};
  }
}

/** Имя поля: раздел и подпись. Без подписи поле не узнать — его не запоминаем */
export const fieldKey = (view: string, label: string | null | undefined) => (label?.trim() ? `${view}|${label.trim().slice(0, 80)}` : '');
