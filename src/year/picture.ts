/** Картинка плана: что на ней написано и как её отправить */
import { isNative } from '../platform';
import { isIOS } from '../io/download';
import { fmtDate } from '../i18n/dates';
import { isRtl, LANG_TAG, t } from '../i18n/index';
import { fromYmd } from '../utils/mapTasks';
import { ART_SIZE, drawYear, type ArtFormat, type ArtStyle, type YearArt } from './art/draw';
import type { PlanRow, YearLook } from './plan';

export const styleOf = (l: YearLook | undefined): ArtStyle => (l?.style && ['night', 'dawn', 'poster', 'ticket'].includes(l.style) ? l.style : 'night');
export const formatOf = (l: YearLook | undefined): ArtFormat => (l?.format === 'post' ? 'post' : 'story');

const day = (ymd: string, year: number) => {
  const d = fromYmd(ymd);
  // срок в другом году без года читался бы неверно
  return fmtDate(d, { day: 'numeric', month: 'long', ...(d.getFullYear() === year ? {} : { year: 'numeric' }) });
};

/** Всё, что попадёт на картинку: убранные человеком цели и слово года — нет */
export function yearArt(year: number, rows: readonly Pick<PlanRow, 'item' | 'goal'>[], word: string, look: YearLook | undefined): YearArt {
  const hide = new Set(look?.hide ?? []);
  return {
    year,
    caption: t('Мой план на год'),
    goals: rows
      .filter((r) => !hide.has(r.item.id))
      .map(({ goal: g }) => ({
        title: g.title.replace(/\s+/g, ' ').trim() || t('Без названия'),
        ...(g.deadline ? { date: t('до {date}', { date: day(g.deadline, year) }) } : {}),
        ...(g.status === 'done' ? { done: true } : {}),
      })),
    ...(word.trim() && !look?.noWord ? { word: word.replace(/\s+/g, ' ').trim() } : {}),
    wordLabel: t('Слово года'),
    from: t('Отправление'),
    to: t('Прибытие'),
    stops: t('Остановки'),
    last: day(`${year - 1}-12-31`, year - 1),
    first: day(`${year}-01-01`, year),
    lang: LANG_TAG,
    rtl: isRtl,
  };
}

const TYPE = 'image/jpeg';

/** Есть ли системное «Поделиться» с файлами: в приложении и на телефоне. На компьютере — «Скачать» */
export function canShareFile(): boolean {
  if (isNative() || (isIOS() && typeof navigator.share === 'function')) return true;
  try {
    return matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File(['1'], 'a.jpg', { type: TYPE })] });
  } catch {
    return false;
  }
}

/** Готовый файл в полном размере */
export async function yearBlob(art: YearArt, style: ArtStyle, format: ArtFormat): Promise<Blob> {
  const canvas = document.createElement('canvas');
  try {
    if (!drawYear(canvas, art, style, format)) throw new Error('canvas');
    // зерно в PNG весит мегабайты; в JPEG разницы не видно
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('blob'))), TYPE, 0.94));
  } finally {
    canvas.width = canvas.height = 0; // освободить память (важно для iOS)
  }
}

/** Отправить картинку: «Поделиться» на телефоне, файл на компьютере */
export async function sendYearPicture(art: YearArt, style: ArtStyle, format: ArtFormat): Promise<void> {
  const [blob, { downloadBlob }] = await Promise.all([yearBlob(art, style, format), import('../io/download')]);
  const name = `supermind-${art.year}-${ART_SIZE[format].h}.jpg`;
  if (!isNative() && !isIOS() && canShareFile()) {
    try {
      await navigator.share({ files: [new File([blob], name, { type: TYPE })] });
      return;
    } catch (e) {
      // меню закрыли — это не ошибка; не разрешили — сохраняем файлом
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  await downloadBlob(blob, name);
}
