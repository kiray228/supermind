import { rng } from './planets';

/** Звёздное небо с туманностью: рисуется один раз на весь слой */
export function paintStars(cv: HTMLCanvasElement, w: number, h: number, seed: number, nebula: string | null) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const r = rng(seed);
  if (nebula) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const x = r() * w;
      const y = r() * h;
      const R = (0.22 + r() * 0.4) * Math.max(w, h);
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, nebula);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.05 + r() * 0.09;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const n = Math.min(420, Math.round((w * h) / 1900));
  for (let i = 0; i < n; i++) {
    const v = r();
    const rad = v > 0.97 ? 1.5 : v > 0.8 ? 0.95 : 0.55;
    ctx.globalAlpha = 0.25 + r() * 0.65;
    ctx.fillStyle = r() < 0.2 ? '#bcd4ff' : r() < 0.15 ? '#ffe2bd' : '#ffffff';
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
