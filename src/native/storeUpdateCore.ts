/** Обновление из App Store: разбор ответа iTunes Lookup (без зависимостей — проверяется тестами) */
import { newer } from '../ui/updateCheck';

const VERSION = /^\d+(\.\d+)*$/;

/** Страны, в магазинах которых спрашивать: страна устройства, затем Казахстан и США, без повторов */
export function lookupCountries(locales: readonly string[]): string[] {
  const own: string[] = [];
  for (const l of locales) {
    // «ru-KZ», «kk-Cyrl-KZ» → kz; «ru» и «es-419» — страны нет
    const region = l.split(/[-_]/).slice(1).find((p) => /^[A-Za-z]{2}$/.test(p));
    if (region) {
      own.push(region.toLowerCase());
      break;
    }
  }
  return [...new Set([...own, 'kz', 'us'])];
}

/** Ответ https://itunes.apple.com/lookup (объект или строка JSON) → запись о приложении; нет такого в этой стране — null */
export function parseLookup(data: unknown): { version: string; minOs?: string } | null {
  let j = data;
  if (typeof j === 'string') {
    try {
      // Apple отвечает text/javascript с пустыми строками в начале — CapacitorHttp отдаёт это текстом
      j = JSON.parse(j.trim());
    } catch {
      return null;
    }
  }
  const list = (j as { results?: unknown } | null)?.results;
  const r = (Array.isArray(list) ? list[0] : null) as { version?: unknown; minimumOsVersion?: unknown } | null;
  if (!r || typeof r.version !== 'string' || !VERSION.test(r.version)) return null;
  return { version: r.version, ...(typeof r.minimumOsVersion === 'string' && VERSION.test(r.minimumOsVersion) ? { minOs: r.minimumOsVersion } : {}) };
}

/** Версия iOS из User-Agent: «CPU iPhone OS 17_5_1 like Mac OS X» → '17.5.1'. iPad выдаёт себя за Mac — null */
export function iosVersion(ua: string): string | null {
  return /\bOS (\d+(?:_\d+)*) like Mac OS X/.exec(ua)?.[1].replace(/_/g, '.') ?? null;
}

/** Есть ли что предложить: версия новее и подходит этой iOS. «1.56.0» показываем как «1.56» */
export function storeUpdateFrom(found: { version: string; minOs?: string } | null, current: string, os: string | null): { version: string } | null {
  if (!found || !newer(found.version, current)) return null;
  if (found.minOs && os && newer(found.minOs, os)) return null;
  return { version: found.version.replace(/^(\d+\.\d+)\.0$/, '$1') };
}
