/** Картинка у темы карты: выбрать файл, вставить из буфера, бросить мышью — один путь, с понятной ошибкой. */
import { pickFile } from '../io/download';
import { toast } from '../store/appStore';
import { useDoc } from '../store/docStore';
import { findInSheet } from '../utils/tree';
import { t } from '../i18n/index';

function seeThrough(px: Uint8ClampedArray): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return true;
  return false;
}

/** Уменьшить картинку: карта хранит её внутри себя и целиком ходит между устройствами */
async function shrink(file: File, max = 640): Promise<{ src: string; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('image'));
      i.src = url;
    });
    // SVG без размеров сообщает 0×0
    const iw = img.naturalWidth || max;
    const ih = img.naturalHeight || max;
    const k = Math.min(1, max / Math.max(iw, ih));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * k));
    c.height = Math.max(1, Math.round(ih * k));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    // прозрачный фон в JPEG стал бы чёрным, а фотография в PNG весит в десять раз больше
    const png = file.type === 'image/png' || (/webp|gif|svg|avif/.test(file.type) && seeThrough(ctx.getImageData(0, 0, c.width, c.height).data));
    return { src: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86), w: c.width, h: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function putImage(id: string, file: File): Promise<void> {
  try {
    const image = await shrink(file);
    const s = useDoc.getState();
    const sh = s.sheet();
    // пока картинка читалась, тему могли удалить
    if (sh && findInSheet(sh, id)) s.updateTopic(id, { image });
  } catch {
    toast(t('Эту картинку открыть не удалось. Подойдут JPG, PNG, WebP'));
  }
}

export async function pickImage(id: string): Promise<void> {
  const file = await pickFile('image/*');
  if (file) await putImage(id, file);
}
