/**
 * Часть приложения не загрузилась (на сайте вышла новая версия, старых файлов уже нет) — перезагрузить страницу, но не по кругу.
 * Без зависимостей: нужен и в main.tsx, до загрузки самого приложения.
 */
declare const __BUILD_ID__: string;
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
const KEY = 'sm-reload';
/** столько после перезагрузки вторая — только если страница и правда стала новой версией */
export const QUIET = 10 * 60_000;

export interface ReloadMark {
  at: number;
  build: string;
  /** перезагрузок подряд */
  n: number;
}

/** Ошибка загрузки файла приложения (Chrome, Firefox, Safari, стили Vite) — не ошибка в данных или коде раздела */
export function isChunkError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(m);
}

/** Поможет ли перезагрузка: без сети — нет; та же сборка не догрузилась и после перезагрузки — нет; больше двух подряд — нет */
export function mayReload(mark: ReloadMark | null, now: number, build: string, online: boolean): boolean {
  if (!online) return false;
  if (!mark || now - mark.at > QUIET || mark.at > now + 60_000) return true;
  return mark.build !== build && mark.n < 2;
}

export function parseMark(raw: string | null): ReloadMark | null {
  try {
    const m = JSON.parse(raw ?? 'null') as ReloadMark | null;
    return m && Number.isFinite(m.at) && typeof m.build === 'string' ? { at: m.at, build: m.build, n: Number(m.n) || 1 } : null;
  } catch {
    return null;
  }
}

/** Отметить перезагрузку. false — нельзя (уже пробовали, нет сети, негде запомнить): показать сообщение с кнопкой */
export function takeReload(): boolean {
  try {
    const now = Date.now();
    const mark = parseMark(sessionStorage.getItem(KEY));
    if (!mayReload(mark, now, BUILD, navigator.onLine !== false)) return false;
    const n = mark && now - mark.at <= QUIET ? mark.n + 1 : 1;
    sessionStorage.setItem(KEY, JSON.stringify({ at: now, build: BUILD, n } satisfies ReloadMark));
    return true;
  } catch {
    return false;
  }
}
