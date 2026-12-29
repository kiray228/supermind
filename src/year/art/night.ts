/** «Созвездие»: синий час над горами, год и цели — созвездия, слово года — на тёмном склоне */
import { starNumber } from './digits';
import { Pen, roomy, seeded, SITE, type TextStyle } from './pen';

const WHITE = '#f4f8ff';
const GOLD = '#ffd9a0';

/** Склон: ломаная от левого края до правого, y — средняя высота */
function ridge(p: Pen, y: number, amp: number, seed: number, rough: number): [number, number][] {
  const rnd = seeded(seed);
  let pts: [number, number][] = [
    [-20, y + (rnd() - 0.5) * amp],
    [p.w * (0.3 + rnd() * 0.3), y - amp * (0.5 + rnd() * 0.5)],
    [p.w + 20, y + (rnd() - 0.3) * amp],
  ];
  for (let k = 0, d = amp * 0.55; k < 6; k++, d *= rough) {
    pts = pts.flatMap((a, i) => {
      const b = pts[i + 1];
      return b ? [a, [(a[0] + b[0]) / 2 + (rnd() - 0.5) * (b[0] - a[0]) * 0.2, (a[1] + b[1]) / 2 + (rnd() - 0.5) * d] as [number, number]] : [a];
    });
  }
  return pts;
}

function hill(p: Pen, pts: [number, number][], top: string, bottom: string, depth: number) {
  const { c, w, h } = p;
  const y0 = Math.min(...pts.map((q) => q[1]));
  const g = c.createLinearGradient(0, y0, 0, y0 + depth);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  c.fillStyle = g;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.lineTo(w + 20, h + 20);
  c.lineTo(-20, h + 20);
  c.closePath();
  c.fill();
}

function star(p: Pen, x: number, y: number, r: number, rgb = '214,232,255', core = '#ffffff') {
  p.glow(x, y, r * 6, rgb, 0.5);
  p.glow(x, y, r * 2.4, rgb, 0.8);
  p.circle(x, y, r, core);
}

/** Лучи у звёзд целей */
function rays(p: Pen, x: number, y: number, len: number, rgb: string) {
  const { c } = p;
  for (const [dx, dy, k] of [[1, 0, 1], [0, 1, 1], [0.7, 0.7, 0.4], [0.7, -0.7, 0.4]]) {
    const l = len * k;
    const g = c.createLinearGradient(x - dx * l, y - dy * l, x + dx * l, y + dy * l);
    g.addColorStop(0, `rgba(${rgb},0)`);
    g.addColorStop(0.5, `rgba(${rgb},0.9)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.strokeStyle = g;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(x - dx * l, y - dy * l);
    c.lineTo(x + dx * l, y + dy * l);
    c.stroke();
  }
}

export function night(p: Pen) {
  const { c, w, h, a, tall } = p;
  const rnd = seeded(a.year * 31);
  const land = tall ? h - 420 : h - 262;

  const sky = c.createLinearGradient(0, 0, 0, land + 60);
  sky.addColorStop(0, '#050d1e');
  sky.addColorStop(0.42, '#0b2342');
  sky.addColorStop(0.72, '#1c4f6b');
  sky.addColorStop(0.88, '#6f9a9c');
  sky.addColorStop(1, '#f3bd84');
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);

  // Млечный путь — наискось от верхнего угла
  for (let i = 0; i < 46; i++) {
    const k = i / 45;
    const x = w * (0.98 - k * 0.95) + (rnd() - 0.5) * 150;
    const y = land * (0.02 + k * 0.72) + (rnd() - 0.5) * 130;
    p.glow(x, y, 120 + rnd() * 170, i % 3 ? '126,176,220' : '255,226,196', 0.045);
  }
  // сетка звёздной карты
  c.strokeStyle = 'rgba(190,220,255,0.07)';
  c.lineWidth = 1.5;
  for (let i = 1; i < 7; i++) {
    c.beginPath();
    c.arc(w * 0.82, -h * 0.06, i * (tall ? 270 : 215), 0, Math.PI * 2);
    c.stroke();
  }
  // зерно прячет сетку, которой браузер сглаживает тёмные градиенты
  p.grain(0.05);
  const many = tall ? 420 : 300;
  for (let i = 0; i < many; i++) {
    // половина звёзд держится Млечного пути
    const k = rnd();
    const band = i % 2 === 0;
    const x = band ? w * (0.98 - k * 0.95) + (rnd() + rnd() - 1) * 260 : rnd() * w;
    const y = band ? land * (0.02 + k * 0.72) + (rnd() + rnd() - 1) * 230 : rnd() * land * 0.92;
    const fade = Math.max(0, 1 - y / (land * 0.98));
    const r = 0.8 + rnd() ** 4 * 2.6;
    c.globalAlpha = (0.25 + rnd() * 0.65) * (0.25 + fade * 0.75);
    p.circle(x, y, r, rnd() > 0.82 ? '#ffe3c2' : '#dcebff');
  }
  c.globalAlpha = 1;
  // падающая звезда — одна
  const fx = p.x(w - 250);
  const fy = tall ? 150 : 74;
  const fd = a.rtl ? 1 : -1;
  const tail = c.createLinearGradient(fx, fy, fx - fd * 210, fy - 84);
  tail.addColorStop(0, 'rgba(255,255,255,0.95)');
  tail.addColorStop(1, 'rgba(255,255,255,0)');
  c.strokeStyle = tail;
  c.lineWidth = 3.5;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(fx, fy);
  c.lineTo(fx - fd * 210, fy - 84);
  c.stroke();
  p.glow(fx, fy, 22, '255,255,255', 0.7);

  // свет зари и склоны
  p.glow(w * 0.62, land + 40, tall ? 560 : 430, '255,196,130', 0.42);
  hill(p, ridge(p, land + 36, tall ? 120 : 84, a.year + 1, 0.56), '#3f6c7c', '#1b3f52', 260);
  hill(p, ridge(p, land + 104, tall ? 110 : 70, a.year + 5, 0.54), '#17384a', '#0b1f2e', 220);
  const near = ridge(p, land + (tall ? 176 : 120), tall ? 60 : 40, a.year + 11, 0.5);
  hill(p, near, '#081826', '#050f1a', 200);
  // палатка на склоне: в ней горит свет
  const spot = near.reduce((m, q) => (Math.abs(q[0] - w * 0.77) < Math.abs(m[0] - w * 0.77) ? q : m));
  const tx = p.x(w * 0.77);
  const ty = (a.rtl ? near.reduce((m, q) => (Math.abs(q[0] - tx) < Math.abs(m[0] - tx) ? q : m)) : spot)[1] + 10;
  p.glow(tx, ty - 14, 120, '255,190,110', 0.5);
  const tent = c.createLinearGradient(0, ty - 46, 0, ty);
  tent.addColorStop(0, '#ffb765');
  tent.addColorStop(1, '#ffe0a6');
  c.fillStyle = tent;
  c.beginPath();
  c.moveTo(tx, ty - 48);
  c.lineTo(tx + 46, ty);
  c.lineTo(tx - 46, ty);
  c.closePath();
  c.fill();
  c.fillStyle = '#0a1c2a';
  c.beginPath();
  c.moveTo(tx, ty - 34);
  c.lineTo(tx + 9, ty);
  c.lineTo(tx - 9, ty);
  c.closePath();
  c.fill();
  c.strokeStyle = '#0a1c2a';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(tx - 5, ty - 55);
  c.lineTo(tx + 48, ty + 1);
  c.moveTo(tx + 5, ty - 55);
  c.lineTo(tx - 48, ty + 1);
  c.stroke();

  // год
  const m = 92;
  const cap: TextStyle = { weight: 500, color: 'rgba(232,242,255,0.86)' };
  const top = tall ? 246 : 112;
  p.block(p.fit(a.caption, cap, { width: w - 2 * m - 220, max: 40, min: 28, lines: 1 }), m, top - 30, cap);
  const n = String(a.year).length;
  const r = Math.min(tall ? 84 : 66, (w - 2 * m) / (n * 2.62));
  const gap = (w - 2 * m - n * 2 * r) / (n - 1) / r;
  const yy = top + (tall ? 62 : 48);
  const figures = starNumber(a.year, m, yy, r, Math.min(gap, 0.72));
  for (const f of figures) {
    c.strokeStyle = 'rgba(214,232,255,0.62)';
    c.lineWidth = 2.6;
    c.beginPath();
    f.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (f.closed) c.closePath();
    c.stroke();
    f.points.forEach(([x, y], i) => star(p, x, y, i % 3 === 0 ? 6.4 : 3.6 + (i % 2) * 1.2));
  }

  // цели
  const from = yy + 4 * r + (tall ? 128 : 74);
  const upto = land - (tall ? 90 : 26);
  const st: TextStyle = { weight: 700, color: WHITE };
  const textAt = 244;
  const list = p.fitAll(
    a.goals.map((g) => g.title),
    st,
    { width: w - textAt - 84, height: upto - from, max: (tall ? 74 : 62) * roomy(a.goals.length), min: 34, lines: 4, gap: 0.92, same: true },
  );
  const used = list.reduce((s, f) => s + f.height, 0);
  const free = upto - from - used;
  const pad = list.length > 1 ? Math.min(list[0].size * (tall ? 1.75 : 1.2), free / (list.length - 1)) : 0;
  const block = used + pad * (list.length - 1);
  let y = from + Math.max(0, (upto - from - block) * (tall ? 0.42 : 0.5));
  const wander = [126, 172, 106];
  const spots = list.map((f, i) => {
    const at = { x: p.x(wander[i % 3]), y: y + f.lh / 2, f, top: y };
    y += f.height + pad;
    return at;
  });
  if (spots.length) {
    // линия входит сверху и уходит к горизонту: созвездие больше кадра
    const way: [number, number][] = [
      ...spots.map((s): [number, number] => [s.x, s.y]),
      [p.x(168), Math.min(land - 6, spots[spots.length - 1].y + (tall ? 210 : 120))],
    ];
    c.strokeStyle = 'rgba(214,232,255,0.5)';
    c.lineWidth = 2.6;
    c.beginPath();
    way.forEach(([x, q], i) => (i ? c.lineTo(x, q) : c.moveTo(x, q)));
    c.stroke();
    star(p, way[way.length - 1][0], way[way.length - 1][1], 4);
    spots.forEach((s, i) => {
      const done = a.goals[i].done;
      rays(p, s.x, s.y, 62, done ? '255,206,130' : '255,255,255');
      star(p, s.x, s.y, 12.5, done ? '255,190,100' : '190,220,255', done ? GOLD : '#ffffff');
      if (done) p.check(s.x - 9, s.y - 9, 18, '#5a3410', 3.4);
      // у горизонта небо светлое — буквам нужна тень
      c.shadowColor = 'rgba(4,20,38,0.6)';
      c.shadowBlur = 22;
      p.block(s.f, textAt, s.top, done ? { ...st, color: GOLD } : st);
      c.shadowBlur = 0;
    });
  }

  // слово года и подпись
  const base = h - (tall ? 92 : 48);
  if (a.word) {
    const lab: TextStyle = { weight: 500, color: 'rgba(214,232,255,0.72)' };
    const big: TextStyle = { weight: 700, color: GOLD };
    // справа горит палатка — до неё не доходим
    const f = p.fit(a.word, big, { width: w * 0.77 - 76 - m, max: tall ? 74 : 56, min: tall ? 40 : 34, lines: tall ? 2 : 1 });
    const wy = base - (tall ? 74 : 40) - f.height;
    p.line(a.wordLabel, m, wy - (tall ? 10 : 4), tall ? 30 : 26, lab);
    p.block(f, m, wy, big);
  }
  p.line(SITE, m, base, 28, { weight: 600, color: 'rgba(214,232,255,0.6)' }, 'start');
}
