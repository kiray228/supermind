/**
 * Движок движения: значения (сдвиг, масштаб…) ведёт палец или пружина, прервать можно в любой момент — новое
 * движение продолжает текущее место и скорость. Пружина заранее превращается в ключевые кадры WAAPI с линейными
 * промежутками: так её крутит композитор на всех iPhone (linear() до iOS 27.3 считает главный поток).
 */
import { motionLite } from '../motionMode.ts';
import { capVelocity, crossTime, frameTimes, settleTime, spring, springAt, type Spring } from './springCore.ts';

/** Общие пресеты: [длительность, с; отскок] */
export const MOTION = {
  press: [0.15, 0],
  pop: [0.25, 0],
  snappy: [0.35, 0.15],
  move: [0.35, 0],
  sheet: [0.4, 0],
  fling: [0.45, 0.2],
  leave: [0.3, 0],
  joy: [0.45, 0.3],
} as const;
export type MotionName = keyof typeof MOTION;

export type MotionLevel = 'full' | 'lite' | 'reduced';
/** reduced — просьба системы: без перемещений, только мягкая смена. lite — слабый телефон или мало заряда */
export function motionLevel(): MotionLevel {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 'reduced';
  return motionLite() ? 'lite' : 'full';
}
export function motionSpring(name: MotionName): Spring {
  const [d, b] = MOTION[name];
  return motionLevel() === 'lite' ? spring(d * 0.8, 0) : spring(d, b);
}

type Vals = Record<string, number>;
type Style = Record<string, string>;
/** Что и как рисовать: один набор значений может вести лист, затемнение и кнопку сразу */
export interface Part<V> {
  el: HTMLElement;
  css: (v: V) => Style;
}
export interface GoOpts<V> {
  /** скорость пальца, ед/с; без неё — текущая скорость */
  velocity?: Partial<V>;
  /** не вылетать за цель дальше этого */
  maxOver?: number;
  /** уход за край: остановиться, как только дошло */
  untilCross?: boolean;
  /** уход за край: закончить, когда до цели осталось столько (цель — с запасом за краем) */
  near?: number;
  /** reduced: вместо движения мягко показать или убрать */
  fade?: 'in' | 'out';
}

const FADE_MS = 150;
/** В стиле свойство пишется через дефис (clip-path), в ключевых кадрах — clipPath */
const frame = (s: Style): Style =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k.replace(/-(.)/g, (_, c: string) => c.toUpperCase()), v]));

export function track<V extends Vals>(init: V, parts: Part<V>[], eps: Partial<V> = {}) {
  const keys = Object.keys(init) as (keyof V & string)[];
  const px = (k: keyof V) => eps[k] ?? (k === 'x' || k === 'y' ? 0.3 : 0.001);
  let rest = { ...init };
  let run: { s: Spring; x0: V; v0: V; end: number; anims: Animation[]; stop: (ok: boolean) => void } | null = null;

  const paint = (v: V) => {
    for (const p of parts) for (const [k, val] of Object.entries(p.css(v))) p.el.style.setProperty(k, val);
  };
  const at = (r: NonNullable<typeof run>, t: number) => {
    const x = { ...rest };
    const v = { ...rest };
    for (const k of keys) {
      const q = t >= r.end ? { x: 0, v: 0 } : springAt(r.s, r.x0[k], r.v0[k], t);
      (x as Vals)[k] = rest[k] + q.x;
      (v as Vals)[k] = q.v;
    }
    return { x, v };
  };
  /** Где сейчас и с какой скоростью — по формуле, без чтения стилей. Ещё не началось — время 0 */
  const read = () => {
    if (!run) return { x: { ...rest }, v: Object.fromEntries(keys.map((k) => [k, 0])) as V };
    return at(run, Number(run.anims[0]?.currentTime ?? 0) / 1000);
  };
  /** Остановить там, где видно (палец коснулся) */
  const grab = () => {
    const now = read();
    const r = run;
    run = null;
    rest = now.x;
    paint(rest);
    r?.stop(false);
    return now;
  };

  return {
    read,
    grab,
    get moving() {
      return !!run;
    },
    /** Палец: сразу и 1:1 */
    set(v: Partial<V>) {
      if (run) grab();
      rest = { ...rest, ...v };
      paint(rest);
    },
    /** Место элемента изменилось (выросло окно, вышла клавиатура): сдвинуть точку отсчёта. Дальше — go() */
    shift(d: Partial<V>) {
      const now = grab();
      for (const k of keys) (rest as Vals)[k] += d[k] ?? 0;
      paint(rest);
      return now.v;
    },
    /** Пружина к цели. true — дошло, false — прервали */
    go(target: Partial<V>, name: MotionName | Spring, o: GoOpts<V> = {}): Promise<boolean> {
      const now = grab();
      const s = typeof name === 'string' ? motionSpring(name) : name;
      rest = { ...rest, ...target };
      paint(rest);
      const reduced = motionLevel() === 'reduced';
      const x0 = { ...rest };
      const v0 = { ...rest };
      let end = 0;
      for (const k of keys) {
        const x = now.x[k] - rest[k];
        let v: number = o.velocity?.[k] ?? now.v[k];
        if (o.maxOver !== undefined && v) v = capVelocity(s, x, v, o.maxOver);
        (x0 as Vals)[k] = x;
        (v0 as Vals)[k] = v;
        const full = settleTime(s, x, v, o.near ?? px(k));
        end = Math.max(end, o.untilCross ? crossTime(s, x, v, full) : full);
      }
      const dead = !parts[0]?.el.isConnected || document.visibilityState === 'hidden' || !parts[0].el.animate;
      if (dead || (reduced ? !o.fade : end < 0.01)) return Promise.resolve(true);

      const r = { s, x0, v0, end, anims: [] as Animation[], stop: () => {} } as NonNullable<typeof run>;
      if (reduced) {
        r.end = 0;
        // уходит с места, где его видно, — за край поставим в конце
        if (o.fade === 'out') paint(now.x);
        const frames = o.fade === 'in' ? [{ opacity: 0 }, {}] : [{}, { opacity: 0 }];
        r.anims = parts.map((p) => p.el.animate(frames, { duration: FADE_MS, easing: 'linear', fill: 'both' }));
      } else {
        const times = frameTimes(end);
        const states = times.map((t) => at(r, t).x);
        r.anims = parts.map((p) =>
          p.el.animate(
            states.map((v, i) => ({ ...frame(p.css(v)), offset: times[i] / end })),
            { duration: end * 1000, easing: 'linear' },
          ),
        );
      }
      run = r;
      return new Promise((resolve) => {
        const ms = reduced ? FADE_MS : end * 1000;
        // «конец» может не прийти (скрытая вкладка) — запасной таймер
        const timer = setTimeout(() => r.stop(true), ms + 250);
        r.stop = (ok) => {
          clearTimeout(timer);
          if (run === r) run = null;
          if (ok && reduced) paint(rest);
          r.anims.forEach((a) => ((a.onfinish = null), a.cancel()));
          resolve(ok);
        };
        r.anims[0].onfinish = () => r.stop(true);
      });
    },
  };
}
export type Track<V extends Vals> = ReturnType<typeof track<V>>;

const movers = new WeakMap<HTMLElement, Track<{ x: number; y: number }>>();
const shown = (r: DOMRect) => r.height > 0 && r.bottom > -80 && r.top < innerHeight + 80;

/** FLIP: элементы [data-flip="id"] внутри root плавно переезжают на новые места. mutate обязан изменить DOM сразу (flushSync) */
export function flip(root: HTMLElement, mutate: () => void, name: MotionName = 'move', limit = 40) {
  if (motionLevel() !== 'full') return mutate();
  const all = () => [...root.querySelectorAll<HTMLElement>('[data-flip]')];
  const first = new Map(all().map((el) => [el.dataset.flip, el.getBoundingClientRect()]));
  mutate();
  const els = all().filter((el) => first.has(el.dataset.flip));
  // сначала вернуть всё на настоящие места (записи), потом измерить (чтения)
  const speed = els.map((el) => {
    const v = movers.get(el)?.grab().v;
    if (v) el.style.transform = '';
    movers.delete(el);
    return v;
  });
  const last = els.map((el) => el.getBoundingClientRect());
  let n = 0;
  els.forEach((el, i) => {
    const a = first.get(el.dataset.flip)!;
    const b = last[i];
    const x = a.left - b.left;
    const y = a.top - b.top;
    if (Math.abs(x) + Math.abs(y) < 0.5 || !(shown(a) || shown(b)) || n++ >= limit) return;
    const m = track({ x, y }, [{ el, css: (v) => ({ transform: v.x || v.y ? `translate3d(${v.x}px, ${v.y}px, 0)` : 'none' }) }]);
    movers.set(el, m);
    void m.go({ x: 0, y: 0 }, name, { velocity: speed[i] }).then((ok) => {
      if (!ok || movers.get(el) !== m) return;
      movers.delete(el);
      el.style.transform = '';
    });
  });
}
