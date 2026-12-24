/** Картинки внутри карты: уменьшить до размера, в котором их видно, — карта хранит их в себе. */

function seeThrough(px: Uint8ClampedArray): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return true;
  return false;
}

/** Уменьшить картинку: карта хранит её внутри себя и целиком ходит между устройствами */
export async function shrink(file: Blob, max = 640): Promise<{ src: string; w: number; h: number }> {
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

/** Тяжелее этого картинку из чужого файла ужимаем: несколько фото с телефона — и карта перестаёт синхронизироваться (предел 7,5 МБ) */
const HEAVY = 300 * 1024;

/** Тяжёлое фото из импортируемого файла — поменьше; не вышло или легче не стало — вернуть null (останется как было) */
export async function lighter(bytes: Uint8Array, mime: string, make: typeof shrink = shrink): Promise<string | null> {
  // анимация и вектор при пересжатии портятся
  if (bytes.length < HEAVY || /gif|svg/.test(mime)) return null;
  try {
    const { src } = await make(new Blob([bytes as BlobPart], { type: mime }), 1000);
    return src.length < bytes.length * 1.3 ? src : null;
  } catch {
    return null;
  }
}
