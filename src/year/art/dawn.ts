/** «Рассвет»: тёплая бумага, тонкие цифры, книжный шрифт и солнце над водой */
import { numberWidth, radiusFor, strokeNumber } from './digits';
import { Pen, roomy, seeded, SERIF, SITE, type TextStyle } from './pen';

const INK = '#20302e';
const SOFT = 'rgba(32,48,46,0.6)';
const CORAL = '#d9482b';

/** Солнце поднимается от цели к цели: у первой едва показалось, у третьей — над водой */
function sunMark(p: Pen, x: number, y: number, s: number, phase: number, done: boolean) {
  const { c } = p;
  const r = s * 0.3;
  const line = y + s * 0.2;
  const cy = line + r * (0.35 - phase * 0.8);
  c.save();
  c.beginPath();
  c.rect(x - s, y - s * 2, s * 2, line - y + s * 2);
  c.clip();
  p.circle(x, cy, r, CORAL);
  c.restore();
  c.strokeStyle = INK;
  c.lineWidth = s * 0.05;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - s * 0.5, line);
  c.lineTo(x + s * 0.5, line);
  c.stroke();
  if (done) p.check(x - r * 0.62, cy - r * 0.68, r * 1.24, '#fff6ea', s * 0.065);
}

export function dawn(p: Pen) {
  const { c, w, h, a, tall } = p;
  const rnd = seeded(a.year * 17);
  const sea = tall ? h - 372 : h - 236;
  const m = 88;

  const paper = c.createLinearGradient(0, 0, 0, sea);
  paper.addColorStop(0, '#f6f0e4');
  paper.addColorStop(0.62, '#f7ead7');
  paper.addColorStop(1, '#fbd9b9');
  c.fillStyle = paper;
  c.fillRect(0, 0, w, h);

  // солнце наполовину вышло из воды
  const R = tall ? 268 : 178;
  const sx = p.x(w - (tall ? 318 : 250));
  const sy = sea - R * 0.24;
  p.glow(sx, sy, R * 2.5, '246,140,86', 0.36);
  const disc = c.createLinearGradient(0, sy - R, 0, sea);
  disc.addColorStop(0, '#f6a15a');
  disc.addColorStop(1, '#e2502f');
  c.save();
  c.beginPath();
  c.rect(0, 0, w, sea);
  c.clip();
  p.circle(sx, sy, R, disc);
  c.restore();

  // вода и дорожка света
  const water = c.createLinearGradient(0, sea, 0, h);
  water.addColorStop(0, '#f3c9a6');
  water.addColorStop(0.35, '#e9d3bd');
  water.addColorStop(1, '#dfe0d6');
  c.fillStyle = water;
  c.fillRect(0, sea, w, h - sea);
  c.lineCap = 'round';
  for (let i = 0; i < 15; i++) {
    const k = i / 14;
    const y = sea + 16 + (h - sea) * 0.94 * k ** 1.25;
    const half = R * (0.93 - k * 0.55) * (0.72 + rnd() * 0.4);
    c.strokeStyle = `rgba(224,82,48,${0.86 - k * 0.6})`;
    c.lineWidth = 5 + k * 9;
    c.beginPath();
    c.moveTo(sx - half + rnd() * 26, y);
    c.lineTo(sx + half - rnd() * 26, y);
    c.stroke();
  }
  c.strokeStyle = 'rgba(32,48,46,0.16)';
  c.lineWidth = 2.4;
  for (let i = 0; i < 26; i++) {
    const y = sea + 22 + rnd() * (h - sea - 30);
    const x = rnd() * w;
    const l = 26 + rnd() * 90;
    if (Math.abs(x + l / 2 - sx) < R * 0.9) continue;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + l, y);
    c.stroke();
  }
  c.strokeStyle = 'rgba(32,48,46,0.42)';
  c.lineWidth = 2.6;
  c.beginPath();
  c.moveTo(0, sea);
  c.lineTo(w, sea);
  c.stroke();
  // две птицы
  c.strokeStyle = INK;
  c.lineWidth = 4;
  for (const [bx, by, s] of [[p.x(p.x(sx) - R * 1.3), sy - R * 0.32, 1], [p.x(p.x(sx) - R * 1.52), sy - R * 0.14, 0.7]]) {
    c.beginPath();
    c.moveTo(bx - 26 * s, by - 7 * s);
    c.quadraticCurveTo(bx - 12 * s, by - 15 * s, bx, by);
    c.quadraticCurveTo(bx + 12 * s, by - 15 * s, bx + 26 * s, by - 7 * s);
    c.stroke();
  }

  // год тонкой линией и подпись рядом с ним
  const line = 0.13;
  const gap = 0.62;
  const wide = tall ? 640 : 460;
  const r = radiusFor(a.year, wide, line, gap);
  const top = tall ? 236 : 88;
  c.strokeStyle = INK;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  strokeNumber(c, a.year, p.left(m, numberWidth(a.year, r, line, gap)), top, r, line, gap);
  const cap: TextStyle = { weight: 400, font: SERIF, color: SOFT };
  const cw = w - m - wide - 44 - m;
  const cf = p.fit(a.caption, cap, { width: cw, max: 44, min: 24, lines: 4 });
  p.block(cf, m + wide + 44, top + r * 4 + line * r - cf.height + cf.size * 0.16, cap);

  // цели
  const st: TextStyle = { weight: 700, font: SERIF, color: INK };
  const at = 204;
  const from = top + r * 4 + (tall ? 128 : 66);
  const upto = sy - R - (tall ? 40 : -R * 0.62);
  const list = p.fitAll(
    a.goals.map((g) => g.title),
    st,
    { width: w - at - m, height: upto - from, max: (tall ? 76 : 60) * roomy(a.goals.length), min: 34, lines: 4, gap: 0.8, same: true },
  );
  const used = list.reduce((s, f) => s + f.height, 0);
  const pad = list.length > 1 ? Math.min(list[0].size * (tall ? 1.25 : 0.95), (upto - from - used) / (list.length - 1)) : 0;
  let y = from;
  list.forEach((f, i) => {
    sunMark(p, p.x(m + 42), y + f.lh * 0.5, 84, list.length > 1 ? i / (list.length - 1) : 0.6, !!a.goals[i].done);
    p.block(f, at, y, st);
    y += f.height + pad;
  });

  // слово года — на воде, напротив солнца
  const base = h - (tall ? 84 : 46);
  if (a.word) {
    // курсив есть у латиницы и кириллицы; остальные письменности браузер только перекосил бы
    const big: TextStyle = { weight: 700, font: SERIF, color: INK, italic: /^[\p{Script=Latin}\p{Script=Cyrillic}\P{L}]+$/u.test(a.word) };
    const wy = sea + (tall ? 80 : 56);
    const room = base - 28 - 16 - wy - (tall ? 14 : 6);
    const [f] = p.fitAll([a.word], big, { width: w - m * 2 - R * 1.5, height: room, max: tall ? 76 : 54, min: 26, lines: 2, gap: 0 });
    p.line(a.wordLabel, m, wy, tall ? 32 : 26, { ...cap, color: 'rgba(32,48,46,0.72)' });
    p.block(f, m, wy + (tall ? 14 : 6), big);
  }
  p.line(SITE, m, base, 28, { weight: 400, font: SERIF, color: 'rgba(32,48,46,0.72)' });
  p.grain(0.05, false);
}
