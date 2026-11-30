/** Новая ли версия — без зависимостей (проверяется тестами) */

export interface AppUpdate {
  /** reload — новая сборка сайта; apk — новый APK для Android; store — новая версия в Google Play / App Store */
  kind: 'reload' | 'apk' | 'store';
  version: string;
  url?: string;
}

/** a новее b: '1.50' > '1.49', '1.50.1' > '1.50' */
export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

interface Release {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name: string; browser_download_url: string }[];
}

/** Последний релиз на GitHub → обновление для Android, если он новее и APK уже загружен */
export function apkUpdate(rel: Release, current: string): AppUpdate | null {
  const v = (rel.tag_name ?? '').replace(/^v/, '');
  if (!/^\d+(\.\d+)*$/.test(v) || rel.draft || rel.prerelease || !newer(v, current)) return null;
  const apk = rel.assets?.find((a) => a.name.toLowerCase().endsWith('.apk'));
  // релиз только создан, APK ещё загружается — спросим позже
  if (!apk || !apk.browser_download_url.startsWith('https://')) return null;
  return { kind: 'apk', version: v, url: apk.browser_download_url };
}

/** version.json сайта → обновление, если сборка другая и не старее этой */
export function webUpdate(j: { version?: string; build?: string }, build: string, current: string): AppUpdate | null {
  if (!j.build || j.build === build) return null;
  if (j.version && newer(current, j.version)) return null;
  // «1.50.0» → «1.50», как в названиях релизов
  return { kind: 'reload', version: (j.version ?? '').replace(/\.0$/, '') };
}

/**
 * Найденное в прошлый раз (сохранено вместе с версией приложения from) → ещё актуально или null.
 * Google Play не сообщает номер версии: такое верно, пока само приложение не обновилось.
 */
export function restoreFound(raw: string | null, kind: 'apk' | 'store', current: string): AppUpdate | null {
  try {
    const j = JSON.parse(raw || 'null') as (Partial<AppUpdate> & { from?: string }) | null;
    if (!j || j.kind !== kind || (kind === 'apk' && !j.url)) return null;
    const version = typeof j.version === 'string' ? j.version : '';
    if (version ? !newer(version, current) : j.from !== current) return null;
    return { kind, version, ...(j.url ? { url: j.url } : {}) };
  } catch {
    return null;
  }
}

/** Как часто напоминать об одной и той же версии после «Позже» */
export const PROMPT_EVERY = 4 * 3600_000;

/** Что запомнено о последнем «Позже»: версия и время */
export interface LaterMark {
  v: string;
  at: number;
}

/** Ключ версии для «Позже»: у сайта без номера — сам вид обновления */
export const updateKey = (u: Pick<AppUpdate, 'kind' | 'version'>) => u.version || u.kind;

/**
 * Показывать ли окно «Доступно обновление» сейчас.
 * Нет отметки «Позже» или она про другую (более раннюю) версию — да; иначе не чаще раза в 4 часа на версию.
 * Часы переведены назад (отметка «из будущего») — да, чтобы окно не пропало навсегда.
 */
export function shouldPrompt(u: Pick<AppUpdate, 'kind' | 'version'>, later: LaterMark | null, now: number): boolean {
  if (!later || later.v !== updateKey(u)) return true;
  if (later.at > now) return true;
  return now - later.at >= PROMPT_EVERY;
}

/** Разобрать сохранённую отметку «Позже» (испорченное — как будто её нет) */
export function parseLater(raw: string | null): LaterMark | null {
  try {
    const j = JSON.parse(raw || 'null') as Partial<LaterMark> | null;
    return j && typeof j.v === 'string' && typeof j.at === 'number' && Number.isFinite(j.at) ? { v: j.v, at: j.at } : null;
  } catch {
    return null;
  }
}

/** Можно ли показать окно поверх того, что открыто сейчас */
export interface PromptBlockers {
  /** вход, замок, знакомство, «Что нового», другое окно или меню */
  overlay: boolean;
  /** открыт редактор карты */
  editor: boolean;
  /** идёт сессия фокуса */
  focus: boolean;
  /** открыто голосовое окно */
  voice: boolean;
  /** приложение скрыто */
  hidden: boolean;
}
export const promptBlocked = (b: PromptBlockers) => b.overlay || b.editor || b.focus || b.voice || b.hidden;
