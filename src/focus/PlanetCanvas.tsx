import { memo, useEffect, useRef } from 'react';
import { planetReach, planetTraits, type PlanetId } from './planets';
import { asteroidSprite, forgetSprites, PlanetArt, planetSprite, reducedMotion, SPRITE_PAD } from './render';

/** Кадров в секунду у вращения: медленного поворота хватает, батарея цела */
const FRAME_MS = 125;

/** Крупная живая планета: вращается и растёт вместе с growth (0..1). Не рисует, пока страница скрыта */
export const PlanetCanvas = memo(function PlanetCanvas({ type, seed, minutes, size, growth = 1, spin = true }: { type: PlanetId; seed: number; minutes: number; size: number; growth?: number; spin?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const now = useRef({ growth, spin });
  const redraw = useRef(() => {});

  useEffect(() => {
    now.current = { growth, spin };
    redraw.current();
  }, [growth, spin]);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(size * dpr);
    const tr = planetTraits(type, seed, minutes);
    const R = Math.min(size * 0.33, (size / 2 - 3) / planetReach(tr)) * (0.74 + 0.26 * tr.size) * dpr;
    const still = reducedMotion();
    let turn = 0;
    let last = 0;
    let timer = 0;
    let dead = false;
    const draw = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      art.draw(ctx, cv.width / 2, cv.height / 2, R, turn, now.current.growth);
    };
    const art = new PlanetArt(type, seed, minutes, R, draw);
    const loop = () => {
      timer = 0;
      // кадр мог быть заказан перед закрытием
      if (dead) return;
      const t = performance.now();
      if (now.current.spin && last) turn += Math.min(0.5, (t - last) / 1000);
      last = t;
      if (now.current.spin && art.ready) draw();
      plan();
    };
    const plan = () => {
      if (!timer && !still && document.visibilityState === 'visible') timer = window.setTimeout(() => requestAnimationFrame(loop), FRAME_MS);
    };
    const onVis = () => {
      last = 0;
      plan();
    };
    redraw.current = draw;
    draw();
    plan();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      redraw.current = () => {};
      dead = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      art.destroy();
    };
  }, [type, seed, minutes, size]);

  return <canvas ref={ref} className="pl-canvas" style={{ width: size, height: size }} aria-hidden="true" />;
});

/** Маленькая неподвижная планета (списки, выбор, коллекция) */
export const PlanetThumb = memo(function PlanetThumb({ type, seed, minutes, size, className }: { type: PlanetId; seed: number; minutes: number; size: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    const { ring } = planetTraits(type, seed, minutes);
    const R = px / 2 / (ring ? ring.outer + 0.05 : 1.42);
    const paint = () => {
      const s = planetSprite(type, seed, minutes, R, false, paint);
      if (!s) return;
      cv.width = cv.height = px;
      const side = R * SPRITE_PAD * 2;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(s, (px - side) / 2, (px - side) / 2, side, side);
      if (ring) return;
      // свечение гаснет к краю — без видимого квадрата
      const fade = ctx.createRadialGradient(px / 2, px / 2, R, px / 2, px / 2, px / 2);
      fade.addColorStop(0, '#000');
      fade.addColorStop(1, 'transparent');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, px, px);
    };
    paint();
    return () => forgetSprites(paint);
  }, [type, seed, minutes, size]);
  return <canvas ref={ref} className={className} style={{ width: size, height: size }} aria-hidden="true" />;
});

/** Обломок планеты */
export const AsteroidThumb = memo(function AsteroidThumb({ seed, size, className }: { seed: number; size: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    const paint = () => {
      const s = asteroidSprite(seed, px / 2, paint);
      if (!s) return;
      cv.width = cv.height = px;
      cv.getContext('2d')?.drawImage(s, 0, 0, px, px);
    };
    paint();
    return () => forgetSprites(paint);
  }, [seed, size]);
  return <canvas ref={ref} className={className} style={{ width: size, height: size }} aria-hidden="true" />;
});
