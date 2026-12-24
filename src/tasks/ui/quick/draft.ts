/**
 * Черновик быстрого ввода: текст и выбранное живут до отправки или «Очистить». Закрыли окно (фоном, смахиванием, Esc) —
 * при следующем открытии всё на месте, даже после перезапуска приложения. Пустой текст — черновика нет.
 * И настройка «Узнавать даты» (выключена — слова «когда» остаются словами).
 */
import type { QuickState } from '../../quickResolve';

const KEY = 'sm-quick-draft';
const PLAIN = 'sm-quick-plain';
let mem: QuickState | null | undefined;

const valid = (v: unknown): v is QuickState => {
  const x = v as QuickState | null;
  return !!x && typeof x.text === 'string' && Array.isArray(x.rejected) && !!x.manual && typeof x.manual === 'object';
};

export function loadDraft(): QuickState | null {
  if (mem !== undefined) return mem;
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    mem = valid(v) && v.text.trim() ? v : null;
  } catch {
    mem = null;
  }
  return mem;
}

export function saveDraft(st: QuickState) {
  if (!st.text.trim()) return clearDraft();
  mem = st;
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch {
    /* хранилище недоступно — черновик живёт до перезапуска */
  }
}

export function clearDraft() {
  mem = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* нет хранилища — и стирать нечего */
  }
}

/** Строка ввода в списке отдаёт свой текст окну быстрого ввода («Подробнее…»): окно возьмёт его при открытии */
let handed: QuickState | null = null;
export function handDraft(st: QuickState) {
  handed = st;
  saveDraft(st);
}
export function takeHanded(): QuickState | null {
  const st = handed;
  handed = null;
  return st;
}

export function plainMode(): boolean {
  try {
    return localStorage.getItem(PLAIN) === '1';
  } catch {
    return false;
  }
}
export function setPlainMode(on: boolean) {
  try {
    if (on) localStorage.setItem(PLAIN, '1');
    else localStorage.removeItem(PLAIN);
  } catch {
    /* не запомнилось — действует до закрытия окна */
  }
}

/** Где запоминается выбор «Задача / Событие»: в календаре (там чаще добавляют события). У остальных мест — задача */
export const CAL_KIND_KEY = 'sm-cal-kind';

/** Запомненный выбор для места «+»: событие — { kind: 'event' }; и ключ, куда запомнить новый выбор */
export function rememberedKind(key: string): { kind?: 'event'; kindMemo: string } {
  let ev = false;
  try {
    ev = localStorage.getItem(key) === 'event';
  } catch {
    /* нет хранилища — задача */
  }
  return ev ? { kind: 'event', kindMemo: key } : { kindMemo: key };
}

export function rememberKind(key: string, event: boolean) {
  try {
    if (event) localStorage.setItem(key, 'event');
    else localStorage.removeItem(key);
  } catch {
    /* не запомнилось — в следующий раз задача */
  }
}
