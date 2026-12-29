/** «Плакат»: горячий градиент, цифры в четыре полосы, цели — крупно, у каждой свой размер, слово года — наклейка */
import { numberWidth, radiusFor, strokeNumber } from './digits';
import { Pen, seeded, SITE, type TextStyle } from './pen';

const INK = '#23100f';
const CREAM = '#fff4df';
const BLUE = '#1f3bd6';

/** Число полосами: внешний контур и просветы вырезаются на отдельном холсте, фон остаётся виден */
function stripes(p: Pen, x: number, y: number, r: number, line: number, gap: number) {
  const { a } = p;
  const pad = 4;
  // острый угол «7» выступает за клетку цифры
  const w = numberWidth(a.year, r, line, gap) + pad * 2 + r * 0.3;
  const h = r * (4 + line) + pad * 2;
  // холст — в точках готовой картинки: миниатюра и полный размер одинаково чёткие
  const k = Math.max(0.2, p.c.getTransform().a);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * k);
  cv.height = Math.ceil(h * k);
  const t = cv.getContext('2d');
  if (!t) return;
  t.scale(k, k);
  t.lineJoin = 'miter';
  t.miterLimit = 6;
  const n = 4;
  for (let i = 0; i < n * 2 - 1; i++) {
    t.globalCompositeOperation = i % 2 ? 'destination-out' : 'source-over';
    t.strokeStyle = CREAM;
    strokeNumber(t, a.year, pad, pad, r, line, gap, line * (1 - i / (n * 2 - 1)));
  }
  p.c.drawImage(cv, x - pad, y - pad, w, h);
  cv.width = cv.height = 0;
}

export function poster(p: Pen) {
  const { c, w, h, a, tall } = p;
  c.fillStyle = '#ff7a33';
  c.fillRect(0, 0, w, h);
  p.glow(p.x(w * 0.94), h * 0.02, w * 1.05, '255,205,72', 1);
  p.glow(p.x(w * 0.02), h * 0.3, w * 0.95, '255,86,64', 0.95);
  p.glow(p.x(w * 0.9), h * 0.58, w * 0.9, '255,150,46', 0.9);
  p.glow(p.x(w * 0.1), h * 0.86, w * 1.0, '255,126,150', 0.95);
  p.glow(p.x(w * 0.98), h * 1.0, w * 0.95, '255,214,120', 0.95);

  const m = 64;
  const line = 1.16;
  const gap = 0.2;
  const r = radiusFor(a.year, w - m * 2, line, gap);
  const top = tall ? 236 : 72;
  const cap: TextStyle = { weight: 700, color: INK };
  const cf = p.fit(a.caption, cap, { width: w - m * 2, max: tall ? 48 : 40, min: 28, lines: 1 });
  p.block(cf, m, top - cf.height * 0.3, cap);
  const ny = top + cf.height + (tall ? 18 : 10);
  stripes(p, m, ny, r, line, gap);
  const under = ny + r * (4 + line);

  // цели: каждая — во всю ширину своим размером, как строки афиши
  const st: TextStyle = { weight: 900, color: INK };
  const stick = a.word ? sticker(tall).room : tall ? 180 : 108;
  const from = under + (tall ? 72 : 44);
  const upto = h - stick;
  const list = p.fitPoster(
    a.goals.map((g) => g.title),
    st,
    { width: w - m * 2, height: upto - from, max: tall ? 132 : 104, min: 38, lines: 4, gap: tall ? 50 : 30 },
  );
  const used = list.reduce((s, f) => s + f.height, 0);
  const n = list.length;
  const pad = n > 1 ? Math.min(tall ? 66 : 44, (upto - from - used) / (n - 1)) : 0;
  let y = from;
  list.forEach((f, i) => {
    const done = a.goals[i].done;
    p.block(f, m, y, st);
    if (done) {
      const s = f.size * 0.86;
      const last = f.lines[f.lines.length - 1];
      const end = m + p.measure(st)(last, f.size) + s * 0.34;
      if (end + s < w - 24) {
        const cy = y + f.height - f.lh / 2;
        p.circle(p.x(end + s / 2), cy, s / 2, BLUE);
        p.check(p.x(end + s / 2) - s * 0.3, cy - s * 0.3, s * 0.6, CREAM, s * 0.1);
      }
    }
    y += f.height;
    if (i < n - 1) {
      c.fillStyle = INK;
      c.fillRect(p.left(m, w - m * 2), y + pad / 2 - 2.5, w - m * 2, 5);
    }
    y += pad;
  });

  if (a.word) wordSticker(p, a.word);
  p.line(SITE, m, h - (tall ? 84 : 48), 30, { weight: 700, color: INK });
  p.grain(0.07);
}

/** Наклейка: радиус, отступ снизу и сколько места под ней не занимать целями */
function sticker(tall: boolean) {
  const R = tall ? 206 : 148;
  const under = tall ? 74 : 26;
  return { R, under, room: 2 * R + under + (tall ? 34 : 28) };
}

/** Наклейка-звёздочка со словом года, чуть повёрнута */
function wordSticker(p: Pen, word: string) {
  const { c, w, h, a, tall } = p;
  const big: TextStyle = { weight: 900, color: CREAM };
  const { R, under } = sticker(tall);
  // короткое слово без пробелов (тайский, китайский) не рвём на строки
  const lines = /\s/.test(word) || word.length > 10 ? 3 : 1;
  const f = p.fit(word, big, { width: R * 1.45, max: tall ? 76 : 58, min: 15, lines });
  const x = p.x(w - R - (tall ? 44 : 34));
  const y = h - R - under;
  const rnd = seeded(a.year);
  c.save();
  c.translate(x, y);
  c.rotate(((a.rtl ? 1 : -1) * (7 + rnd() * 3) * Math.PI) / 180);
  c.fillStyle = 'rgba(70,12,10,0.2)';
  burst(c, 8, 12, R);
  c.fillStyle = BLUE;
  burst(c, 0, 0, R);
  c.strokeStyle = 'rgba(255,244,223,0.55)';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(0, 0, R * 0.83, 0, Math.PI * 2);
  c.stroke();
  const lab: TextStyle = { weight: 600, color: 'rgba(255,244,223,0.9)' };
  const lf = p.fit(a.wordLabel, lab, { width: R * 1.2, max: tall ? 30 : 25, min: 15, lines: 1 });
  const total = lf.height + f.height + 6;
  // внутри наклейки свои координаты: по центру, без зеркала
  const put = (s: string, size: number, yy: number, st: TextStyle) => {
    p.font(st, size);
    c.fillStyle = st.color;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.direction = a.rtl ? 'rtl' : 'ltr';
    c.fillText(s, 0, yy);
  };
  let yy = -total / 2;
  put(lf.lines[0], lf.size, yy + (lf.lh - lf.size) / 2 + lf.size * 0.82, lab);
  yy += lf.height + 6;
  f.lines.forEach((s, i) => put(s, f.size, yy + f.lh * i + (f.lh - f.size) / 2 + f.size * 0.82, big));
  c.restore();
}

function burst(c: CanvasRenderingContext2D, x: number, y: number, R: number) {
  const n = 22;
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? R * 0.905 : R;
    const g = (i / (n * 2)) * Math.PI * 2;
    if (i) c.lineTo(x + Math.cos(g) * r, y + Math.sin(g) * r);
    else c.moveTo(x + r, y);
  }
  c.closePath();
  c.fill();
}
