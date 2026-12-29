/** «Билет»: посадочный талон в новый год — цели как остановки, слово года и штрихкод на отрывной части */
import { numberWidth, strokeNumber } from './digits';
import { Pen, roomy, seeded, SITE, type TextStyle } from './pen';

const INK = '#17342f';
const PAPER = '#fbf4e4';
const RED = '#df4a2c';
const SOFT = 'rgba(23,52,47,0.62)';

/** Самолёт носом вправо, длина s */
function plane(p: Pen, x: number, y: number, s: number, color: string) {
  const { c } = p;
  c.save();
  c.translate(x, y);
  c.scale((p.a.rtl ? -s : s) / 100, s / 100);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(50, 0);
  c.quadraticCurveTo(48, -8, 34, -8);
  c.lineTo(14, -8);
  c.lineTo(-10, -44);
  c.lineTo(-22, -44);
  c.lineTo(-10, -8);
  c.lineTo(-32, -8);
  c.lineTo(-42, -21);
  c.lineTo(-50, -21);
  c.lineTo(-44, 0);
  c.lineTo(-50, 21);
  c.lineTo(-42, 21);
  c.lineTo(-32, 8);
  c.lineTo(-10, 8);
  c.lineTo(-22, 44);
  c.lineTo(-10, 44);
  c.lineTo(14, 8);
  c.lineTo(34, 8);
  c.quadraticCurveTo(48, 8, 50, 0);
  c.closePath();
  c.fill();
  c.restore();
}

export function ticket(p: Pen) {
  const { c, w, h, a, tall } = p;
  const rnd = seeded(a.year * 13);
  // поле: карта с изолиниями
  const bg = c.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#1c5a4e');
  bg.addColorStop(1, '#0d3a35');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.lineWidth = 2.4;
  for (const [cx, cy, amp, k0] of [[w * 0.95, h * 0.05, 34, 1.7], [w * 0.02, h * 0.93, 42, 4.1]]) {
    for (let i = 1; i < 15; i++) {
      c.strokeStyle = `rgba(196,236,214,${0.2 - i * 0.009})`;
      c.beginPath();
      for (let g = 0; g <= 120; g++) {
        const t = (g / 120) * Math.PI * 2;
        const rr = i * 46 + amp * Math.sin(t * 3 + k0 + i * 0.22) + amp * 0.6 * Math.sin(t * 5 - i * 0.3);
        const x = cx + Math.cos(t) * rr;
        const y = cy + Math.sin(t) * rr * 1.12;
        if (g) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    }
  }

  const m = tall ? 76 : 64;
  const x0 = m;
  const W = w - m * 2;
  const y0 = tall ? 226 : 56;
  const y1 = tall ? h - 196 : h - 56;
  const stub = tall ? 318 : 224;
  const cutY = y1 - stub;
  const R = 44;
  const N = tall ? 32 : 26;
  const outline = () => {
    c.beginPath();
    c.moveTo(x0 + R, y0);
    c.arcTo(x0 + W, y0, x0 + W, y0 + R, R);
    c.lineTo(x0 + W, cutY - N);
    c.arc(x0 + W, cutY, N, -Math.PI / 2, Math.PI / 2, true);
    c.arcTo(x0 + W, y1, x0 + W - R, y1, R);
    c.arcTo(x0, y1, x0, y1 - R, R);
    c.lineTo(x0, cutY + N);
    c.arc(x0, cutY, N, Math.PI / 2, -Math.PI / 2, true);
    c.arcTo(x0, y0, x0 + R, y0, R);
    c.closePath();
  };
  c.save();
  c.shadowColor = 'rgba(3,22,19,0.5)';
  c.shadowBlur = 60;
  c.shadowOffsetY = 26;
  c.fillStyle = PAPER;
  outline();
  c.fill();
  c.restore();

  const pad = 54;
  const at = m + pad;
  const inner = W - pad * 2;

  // красная полоса сверху
  const band = tall ? 116 : 92;
  c.save();
  outline();
  c.clip();
  c.fillStyle = RED;
  c.fillRect(x0, y0, W, band);
  c.restore();
  const cap: TextStyle = { weight: 700, color: PAPER };
  const cf = p.fit(a.caption, cap, { width: inner - 130, max: tall ? 44 : 38, min: 24, lines: 1 });
  p.block(cf, at, y0 + (band - cf.height) / 2, cap);
  plane(p, p.x(w - at - 32), y0 + band / 2, 62, PAPER);

  // откуда → куда
  const line = 0.52;
  const gap = 0.3;
  const big = tall ? 40 : 37;
  const small = big * (tall ? 0.48 : 0.54);
  const wBig = numberWidth(a.year, big, line, gap);
  const wSmall = numberWidth(a.year - 1, small, line, gap);
  const ry = y0 + band + (tall ? 58 : 38);
  const lab: TextStyle = { weight: 500, color: SOFT };
  const ls = tall ? 28 : 25;
  p.line(a.from, at, ry + ls * 0.8, ls, lab);
  p.line(a.to, w - at - wBig, ry + ls * 0.8, ls, lab);
  const ny = ry + ls + 20;
  const bottom = ny + big * (4 + line);
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  c.strokeStyle = 'rgba(23,52,47,0.42)';
  strokeNumber(c, a.year - 1, p.left(at, wSmall), bottom - small * (4 + line), small, line, gap);
  c.strokeStyle = INK;
  strokeNumber(c, a.year, p.left(w - at - wBig, wBig), ny, big, line, gap);
  const py = bottom - small * (2 + line / 2);
  const pa = at + wSmall + 30;
  const pb = w - at - wBig - 34;
  c.fillStyle = RED;
  for (let q = pa; q < pb - 62; q += 17) p.circle(p.x(q), py, 3.6, RED);
  plane(p, p.x(pb - 28), py, 56, RED);
  const ds = tall ? 30 : 26;
  p.line(a.last, at, bottom + ds * 1.55, ds, { weight: 600, color: INK });
  p.line(a.first, w - at - wBig, bottom + ds * 1.55, ds, { weight: 600, color: INK });
  const hr = bottom + ds * 1.55 + (tall ? 42 : 24);
  c.fillStyle = 'rgba(23,52,47,0.16)';
  c.fillRect(x0 + pad, hr, inner, 2.5);

  // остановки
  const from = hr + (tall ? 50 : 30);
  const upto = cutY - (tall ? 44 : 26);
  if (a.goals.length) {
    p.line(a.stops, at, from + ls * 0.6, ls, lab);
    const st: TextStyle = { weight: 700, color: INK };
    const date: TextStyle = { weight: 500, color: SOFT };
    const top = from + ls + (tall ? 30 : 14);
    const textAt = at + 66;
    const dh = a.goals.some((g) => g.date) ? (tall ? 44 : 34) : 0;
    const list = p.fitAll(
      a.goals.map((g) => g.title),
      st,
      { width: w - textAt - at, height: upto - top - dh * a.goals.length, max: (tall ? 64 : 48) * roomy(a.goals.length), min: 28, lines: 3, gap: 0.5, same: true },
    );
    const used = list.reduce((s, f) => s + f.height + dh, 0);
    const space = list.length > 1 ? Math.min(tall ? 64 : 30, (upto - top - used) / (list.length - 1)) : 0;
    let y = top;
    const lx = p.x(at + 16);
    const ys = list.map((f) => {
      const v = y;
      y += f.height + dh + space;
      return v;
    });
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(lx, ys[0] + list[0].lh / 2);
    c.lineTo(lx, ys[ys.length - 1] + list[list.length - 1].lh / 2);
    c.stroke();
    list.forEach((f, i) => {
      const g = a.goals[i];
      const cy = ys[i] + f.lh / 2;
      p.circle(lx, cy, 19, g.done ? RED : INK);
      if (g.done) p.check(lx - 12, cy - 12, 24, PAPER, 4.6);
      else p.circle(lx, cy, 9.5, PAPER);
      p.block(f, textAt, ys[i], st);
      if (g.date) p.line(g.date, textAt, ys[i] + f.height + dh * 0.72, tall ? 31 : 26, date);
    });
  }

  // отрывная часть
  c.strokeStyle = 'rgba(23,52,47,0.34)';
  c.lineWidth = 4;
  c.lineCap = 'round';
  c.setLineDash([1, 15]);
  c.beginPath();
  c.moveTo(x0 + N + 16, cutY);
  c.lineTo(x0 + W - N - 10, cutY);
  c.stroke();
  c.setLineDash([]);

  const sy = cutY + (tall ? 50 : 34);
  const foot = y1 - (tall ? 46 : 34);
  const codeW = a.word ? inner * 0.4 : inner;
  const codeH = foot - sy - (tall ? 48 : 40);
  const codeAt = a.word ? at + inner - codeW : at;
  let q = 0;
  c.fillStyle = INK;
  while (q < codeW - 3) {
    const bw = Math.min(codeW - q, [3.4, 3.4, 6.8, 10.2][Math.floor(rnd() * 4)]);
    c.fillRect(p.left(codeAt + q, bw), sy, bw, codeH);
    q += bw + [3.4, 6.8, 6.8][Math.floor(rnd() * 3)];
  }
  p.line(SITE, codeAt, foot, tall ? 28 : 26, { weight: 600, color: INK });
  if (a.word) {
    const ws: TextStyle = { weight: 800, color: RED };
    p.line(a.wordLabel, at, sy + ls * 0.8, ls, lab);
    const f = p.fit(a.word, ws, { width: inner - codeW - 40, max: tall ? 80 : 60, min: 28, lines: 2 });
    p.block(f, at, sy + ls + (tall ? 16 : 6), ws);
  }
  p.grain(0.035, false);
}
