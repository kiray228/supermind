/**
 * Картинка «Мой год в пикселях»: заголовок, сетка (месяцы столбцами, дни строками), легенда, подпись SuperMind.
 * Цвета не зависят от темы приложения. Делится так же, как остальные картинки: системное «Поделиться» на телефоне, файл в вебе.
 */
import { t, tn } from '../i18n/index';
import { fmtDate } from '../i18n/dates';
import { EXPORT_FONT } from '../io/exportImage';
import { MOOD_COLORS, MOOD_ORDER, type YearPixelsData } from './pixels';

const W = 1080;
const PAD = 56;
const LABEL_W = 44;
const ROW_H = 27;
const CELL_H = 22;
const GAP = 6;

const BG = '#ffffff';
const INK = '#0f172a';
const SUB = '#64748b';
const EMPTY = '#e2e8f0';
const FUTURE = '#f1f5f9';

/** Название месяца: «май», «May», «мамыр» */
export const monthName = (m: number) => fmtDate(new Date(2024, m, 1), { month: 'long' });

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/** Подпись под заголовком: «отмечено 214 дней · чаще всего 🙂 · лучший месяц — май» */
export function summaryLine(d: YearPixelsData): string {
  const parts = [t('отмечено {n} {days}', { n: d.marked, days: tn(d.marked, 'день', 'дня', 'дней') })];
  if (d.top) parts.push(t('чаще всего {mood}', { mood: d.top.mood }));
  if (d.best) parts.push(t('лучший месяц — {month}', { month: monthName(d.best.month) }));
  return parts.join(' · ');
}

export async function renderYearPixels(d: YearPixelsData): Promise<Blob> {
  const gridTop = 190;
  const gridH = 31 * ROW_H;
  const legendTop = gridTop + gridH + 40;
  const H = legendTop + 150;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('Не удалось создать изображение'));
  try {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = INK;
    ctx.font = `800 46px ${EXPORT_FONT}`;
    ctx.fillText(t('Мой год в пикселях · {year}', { year: d.year }), PAD, PAD + 44);
    ctx.fillStyle = SUB;
    ctx.font = `500 26px ${EXPORT_FONT}`;
    ctx.fillText(summaryLine(d), PAD, PAD + 92);

    // сетка
    const gx = PAD + LABEL_W;
    const colW = (W - PAD - gx) / 12;
    ctx.font = `600 20px ${EXPORT_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = SUB;
    for (let m = 0; m < 12; m++) ctx.fillText(fmtDate(new Date(2024, m, 1), { month: 'short' }).replace('.', '').slice(0, 4), gx + colW * m + colW / 2, gridTop - 14);
    ctx.textAlign = 'right';
    ctx.font = `500 17px ${EXPORT_FONT}`;
    for (const n of [1, 5, 10, 15, 20, 25, 30]) ctx.fillText(String(n), gx - 10, gridTop + (n - 1) * ROW_H + CELL_H - 4);
    for (let m = 0; m < 12; m++) {
      for (let dd = 0; dd < 31; dd++) {
        const c = d.cells[m][dd];
        if (!c) continue;
        ctx.fillStyle = c.color ?? (c.future ? FUTURE : EMPTY);
        box(ctx, gx + colW * m + GAP / 2, gridTop + dd * ROW_H, colW - GAP, CELL_H, 6);
      }
    }

    // легенда: смайлик, цвет, сколько дней
    ctx.textAlign = 'left';
    const items = MOOD_ORDER;
    const itemW = (W - PAD * 2) / 4;
    items.forEach((mood, i) => {
      const x = PAD + (i % 4) * itemW;
      const y = legendTop + Math.floor(i / 4) * 64;
      ctx.fillStyle = MOOD_COLORS[mood];
      box(ctx, x, y, 36, 36, 10);
      ctx.fillStyle = INK;
      ctx.font = `500 30px ${EXPORT_FONT}`;
      ctx.fillText(mood, x + 48, y + 30);
      const n = d.counts.find((c) => c.mood === mood)?.n ?? 0;
      ctx.fillStyle = SUB;
      ctx.font = `600 22px ${EXPORT_FONT}`;
      ctx.fillText(String(n), x + 92, y + 28);
    });

    ctx.textAlign = 'right';
    ctx.fillStyle = SUB;
    ctx.font = `700 24px ${EXPORT_FONT}`;
    ctx.fillText('SuperMind', W - PAD, H - 30);
    ctx.textAlign = 'left';

    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('Не удалось создать изображение')))), 'image/png'));
  } finally {
    canvas.width = canvas.height = 0; // освободить память (важно для iOS)
  }
}

/** Отправить картинку: «Поделиться» на телефоне, файл в вебе */
export async function shareYearPixels(d: YearPixelsData): Promise<void> {
  const [blob, { downloadBlob }] = await Promise.all([renderYearPixels(d), import('../io/download')]);
  await downloadBlob(blob, `supermind-year-${d.year}.png`);
}
