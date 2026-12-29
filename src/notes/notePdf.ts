/** Заметка → PDF: страницы рисуются на холсте шрифтами устройства, поэтому работают все языки приложения и телефоны без печати */
import { layoutNote, type Measure, PAGE, type PaperPage, type TextStyle } from './paperCore';
import type { Block } from './model';

const SCALE = 2;
/** точек PDF в точке страницы */
const PT = 595.28 / PAGE.w;
const INK = { text: '#1b1b1f', faint: '#6b7280', link: '#0b63ce', mark: '#fff1a8', code: '#eef0f3', bar: '#c5cad3' };

export async function notePdf(title: string, blocks: Block[], images: Map<string, HTMLImageElement>): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.w * SCALE;
  canvas.height = PAGE.h * SCALE;
  const c = canvas.getContext('2d')!;
  const family = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const font = (s: TextStyle) => `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${s.size}px ${s.mono ? 'ui-monospace, Consolas, monospace' : family}`;
  const measure: Measure = (text, s) => {
    c.font = font(s);
    return c.measureText(text).width;
  };
  const pages = layoutNote(title, blocks, Object.fromEntries([...images].map(([id, i]) => [id, { w: i.naturalWidth, h: i.naturalHeight }])), measure);
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  pdf.setProperties({ title, creator: 'SuperMind' });
  for (const [n, page] of pages.entries()) {
    if (n) pdf.addPage('a4');
    // дневник за год — десятки страниц: между ними экран успевает отвечать
    if (n && n % 4 === 0) await new Promise((r) => setTimeout(r));
    draw(page);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, PAGE.w * PT, PAGE.h * PT);
    // ссылки остаются ссылками
    for (const it of page)
      if (it.kind === 'line') for (const p of it.pieces) if (p.run.href) pdf.link(p.x * PT, it.y * PT, p.w * PT, it.h * PT, { url: p.run.href });
  }
  canvas.width = canvas.height = 0; // освободить память (важно для iOS)
  return pdf.output('blob');

  function draw(page: PaperPage) {
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, PAGE.w, PAGE.h);
    c.textBaseline = 'middle';
    for (const it of page) {
      if (it.kind === 'rule') {
        c.fillStyle = INK.bar;
        c.fillRect(PAGE.m, it.y, PAGE.w - 2 * PAGE.m, 1);
      } else if (it.kind === 'image') c.drawImage(images.get(it.id)!, it.x, it.y, it.w, it.h);
      else {
        if (it.bg) {
          c.fillStyle = INK.code;
          c.fillRect(it.bg.x, it.y, it.bg.w, it.h + 0.5);
        }
        if (it.bar !== undefined) {
          c.fillStyle = INK.bar;
          c.fillRect(it.bar, it.y, 3, it.h + 0.5);
        }
        const mid = it.y + it.h / 2;
        c.direction = it.rtl ? 'rtl' : 'ltr';
        c.textAlign = it.rtl ? 'right' : 'left';
        for (const { x, w, run } of it.pieces) {
          if (run.mark || (run.code && !it.bg)) {
            c.fillStyle = run.mark ? INK.mark : INK.code;
            c.fillRect(x - 1, it.y + 2, w + 2, it.h - 4);
          }
          c.fillStyle = run.href ? INK.link : it.faint ? INK.faint : INK.text;
          c.font = font({ ...it.style, bold: it.style.bold || run.bold, italic: it.style.italic || run.italic, mono: it.style.mono || run.code });
          c.fillText(run.text, it.rtl ? x + w : x, mid);
          if (run.strike) c.fillRect(x, mid, w, 1);
          if (run.href) c.fillRect(x, mid + it.style.size * 0.5, w, 0.75);
        }
      }
    }
  }
}
