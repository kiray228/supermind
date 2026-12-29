/**
 * Живая сцена с планетой: вращение, палец, рост, рассвет после сна. Без React.
 * Бережёт телефон: 10–12 кадров в секунду (на слабом — реже: кадр занимает не больше четверти времени),
 * за экраном и в фоне стоит, память отдаёт в destroy().
 */
import { lookOf, STAGES, sumDeeds, type AreaXp } from './model';
import { growGlobe, reachOf, type Globe } from './globe';

export interface SceneOptions {
  seed: number;
  w: number;
  h: number;
  /** без самостоятельного движения («меньше движения», лёгкий режим) */
  still: boolean;
  /** слабое устройство: мельче раскраска и холст */
  lite: boolean;
  /** 0 — начать со спящей */
  day?: number;
  /** шар готов и нарисован */
  onReady?: () => void;
}

/** Полный оборот — две минуты */
const SPIN = (Math.PI * 2) / 120;
const CALM_MS = 90;
const BUSY_MS = 33;
/** Сколько держится каждая ступень в показе «вот что вы вырастили» */
const STEP_MS = 560;

const scaled = (d: AreaXp, k: number): AreaXp => Object.fromEntries(Object.entries(d).map(([a, v]) => [a, v * k])) as AreaXp;

export class PlanetScene {
  private globe: Globe | null = null;
  private dead = false;
  private yaw = 0;
  private speed = 0;
  private time = 0;
  private day: number;
  private waking = false;
  private last = 0;
  private cost = 12;
  private timer = 0;
  private raf = 0;
  private drag: { id: number; x: number; at: number } | null = null;
  private shown = true;
  private dirty = true;
  private show: { at: number; next: number; deeds: AreaXp; stage: number; onStep: (i: number) => void; onEnd: () => void } | null = null;
  private seer: IntersectionObserver | null = null;
  private R: number;
  private ctx: CanvasRenderingContext2D | null;

  private cv: HTMLCanvasElement;
  private o: SceneOptions;

  constructor(cv: HTMLCanvasElement, o: SceneOptions, deeds: AreaXp) {
    this.cv = cv;
    this.o = o;
    const look = lookOf(deeds, o.seed);
    const dpr = Math.min(o.lite ? 1.5 : 2, window.devicePixelRatio || 1);
    cv.width = Math.round(o.w * dpr);
    cv.height = Math.round(o.h * dpr);
    this.ctx = cv.getContext('2d');
    this.day = o.day ?? 1;
    this.R = Math.min(o.h * 0.385, (o.w / 2 / reachOf(look)) * 0.98) * dpr;
    const big = this.R > 130 && !o.lite;
    void growGlobe(look, { R: this.R, tex: big ? 1024 : 512, geo: 256, ball: dpr > 1 ? 0.75 : 1 }, { work: 12, alive: () => !this.dead, day: this.day }).then((g) => {
      if (!g) return;
      if (this.dead) return g.destroy();
      this.globe = g;
      this.yaw = g.faceYaw;
      this.frame();
      o.onReady?.();
      this.plan();
    });
    cv.addEventListener('pointerdown', this.down);
    cv.addEventListener('pointermove', this.move);
    cv.addEventListener('pointerup', this.up);
    cv.addEventListener('pointercancel', this.up);
    document.addEventListener('visibilitychange', this.wakeLoop);
    if (typeof IntersectionObserver !== 'undefined') {
      this.seer = new IntersectionObserver((e) => {
        this.shown = e[e.length - 1].isIntersecting;
        this.wakeLoop();
      });
      this.seer.observe(cv);
    }
  }

  /** Новый облик: выросшее появляется на глазах за grow мс */
  setDeeds(deeds: AreaXp, grow = 700) {
    if (!this.globe || this.show) return;
    this.globe.setLook(lookOf(deeds, this.o.seed), this.o.still ? 0 : grow);
    this.poke();
  }

  /** Рассвет над спящей */
  wake() {
    if (this.o.still) this.day = 1;
    else this.waking = true;
    this.poke();
  }

  /** Показать рост от камня до сегодняшней планеты */
  reveal(deeds: AreaXp, stage: number, onStep: (i: number) => void, onEnd: () => void) {
    if (!this.globe) return;
    this.day = 1;
    this.waking = false;
    this.speed = 0;
    // издалека — и к концу показа лицом, где главный город
    this.yaw = this.globe.faceYaw + 2.6;
    this.show = { at: 0, next: 0, deeds, stage, onStep, onEnd };
    this.poke();
  }

  endReveal() {
    const s = this.show;
    if (!s || !this.globe) return;
    this.show = null;
    this.globe.setLook(lookOf(s.deeds, this.o.seed));
    s.onEnd();
    this.poke();
  }

  private stepReveal(now: number) {
    const s = this.show;
    if (!s || !this.globe || now < s.at || !this.globe.paint(0)) return;
    if (s.next > s.stage) return this.endReveal();
    const i = s.next++;
    const total = sumDeeds(s.deeds);
    const mid = i === s.stage ? total : i ? STAGES[i].at + 0.55 * (STAGES[i + 1].at - STAGES[i].at) : 0;
    this.globe.setLook(lookOf(scaled(s.deeds, total ? mid / total : 0), this.o.seed), i ? 420 : 0);
    s.at = now + (i === s.stage ? STEP_MS * 2 : STEP_MS);
    s.onStep(i);
  }

  // ---------- Палец ----------

  private down = (e: PointerEvent) => {
    if (this.drag || (e.pointerType === 'mouse' && e.button)) return;
    this.drag = { id: e.pointerId, x: e.clientX, at: e.timeStamp };
    this.speed = 0;
    this.cv.setPointerCapture?.(e.pointerId);
    this.poke();
  };
  private move = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return;
    const scale = this.cv.width / Math.max(1, this.cv.clientWidth);
    const turn = (-(e.clientX - this.drag.x) * scale) / this.R;
    const dt = Math.max(8, e.timeStamp - this.drag.at) / 1000;
    this.speed = this.speed * 0.6 + (turn / dt) * 0.4;
    this.yaw += turn;
    this.drag.x = e.clientX;
    this.drag.at = e.timeStamp;
    this.poke();
  };
  private up = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return;
    // палец остановился и только потом поднялся — раскрутки нет
    if (e.timeStamp - this.drag.at > 90 || this.o.still) this.speed = 0;
    this.speed = Math.max(-5, Math.min(5, this.speed));
    this.drag = null;
    this.poke();
  };

  // ---------- Кадры ----------

  private poke() {
    this.dirty = true;
    this.plan();
  }
  private wakeLoop = () => {
    this.last = 0;
    this.plan();
  };
  private busy() {
    return !!this.drag || Math.abs(this.speed) > 0.05 || this.waking || !!this.show;
  }

  private plan() {
    if (this.timer || this.raf || this.dead || !this.globe) return;
    if (!this.shown || document.visibilityState !== 'visible') return;
    if (this.o.still && !this.dirty && !this.busy()) return;
    const wait = this.busy() ? Math.max(BUSY_MS, this.cost * 1.4) : Math.max(CALM_MS, this.cost * 4);
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.frame();
        this.plan();
      });
    }, wait - Math.min(wait, this.cost));
  }

  private frame() {
    const { globe, ctx, cv } = this;
    if (this.dead || !globe || !ctx) return;
    const now = performance.now();
    const dt = this.last ? Math.min(0.2, (now - this.last) / 1000) : 0;
    this.last = now;
    if (!this.o.still) this.time += dt;
    if (!this.drag) {
      if (Math.abs(this.speed) > 0.05) {
        this.yaw += this.speed * dt;
        this.speed *= Math.exp(-2.2 * dt);
      } else if (this.show) this.yaw += (globe.faceYaw - this.yaw) * (1 - Math.exp((-3.4 / (this.show.stage + 2)) * dt / (STEP_MS / 1000)));
      else if (!this.o.still) this.yaw -= SPIN * dt;
    }
    if (this.waking) {
      this.day = Math.min(1, this.day + dt / 3);
      if (this.day === 1) this.waking = false;
    }
    this.stepReveal(now);
    const painted = globe.paint(this.show ? 24 : 8);
    const t0 = performance.now();
    ctx.clearRect(0, 0, cv.width, cv.height);
    const growing = globe.draw(ctx, cv.width / 2, cv.height * 0.5, { yaw: this.yaw, time: this.time, day: Math.round(this.day * 40) / 40 });
    this.cost += (performance.now() - t0 - this.cost) * 0.3;
    this.dirty = growing || !painted;
  }

  destroy() {
    this.dead = true;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.seer?.disconnect();
    document.removeEventListener('visibilitychange', this.wakeLoop);
    for (const [k, f] of [['pointerdown', this.down], ['pointermove', this.move], ['pointerup', this.up], ['pointercancel', this.up]] as const) this.cv.removeEventListener(k, f);
    this.globe?.destroy();
    this.globe = null;
    this.cv.width = this.cv.height = 0;
  }
}
