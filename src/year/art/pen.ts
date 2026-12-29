/** Общее для стилей картинки: полотно, зеркало для письма справа налево, текст, случайные числа от года */
import { fit, fitAll, fitPoster, isRtlText, type Fitted, type Measure } from './text';

export interface ArtGoal {
  title: string;
  /** срок словами: «до 31 марта» */
  date?: string;
  done?: boolean;
}

export interface YearArt {
  year: number;
  /** «Мой план на год» */
  caption: string;
  goals: ArtGoal[];
  word?: string;
  /** «Слово года» */
  wordLabel: string;
  /** подписи билета */
  from: string;
  to: string;
  stops: string;
  /** вылет — 31 декабря прошлого года, прибытие — 1 января (словами) */
  last: string;
  first: string;
  /** код языка: переносы в японском и тайском, вид иероглифов */
  lang: string;
  rtl: boolean;
}

/** Одна или две цели — строки крупнее: место не должно пустовать */
export const roomy = (n: number) => (n === 1 ? 1.45 : n === 2 ? 1.16 : 1);

export const SITE = 'supermind.kz';
export const SANS = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, 'Noto Sans', 'Helvetica Neue', Arial, sans-serif";
export const SERIF = "ui-serif, 'New York', 'Noto Serif', Cambria, 'Times New Roman', serif";

/** Повторяемые случайные числа: картинка одного года всегда одинаковая */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TextStyle {
  weight: number;
  font?: string;
  color: string | CanvasGradient;
  italic?: boolean;
}

export class Pen {
  readonly c: CanvasRenderingContext2D;
  readonly w: number;
  readonly h: number;
  readonly a: YearArt;
  /** высокая картинка для сторис (9:16); иначе — для ленты (4:5) */
  readonly tall: boolean;
  constructor(c: CanvasRenderingContext2D, w: number, h: number, a: YearArt) {
    this.c = c;
    this.w = w;
    this.h = h;
    this.a = a;
    this.tall = h > w * 1.5;
  }

  /** Отступ от начала строки: в арабском — справа */
  x(v: number): number {
    return this.a.rtl ? this.w - v : v;
  }

  /** Левый край блока шириной w, который начинается в v */
  left(v: number, w: number): number {
    return this.a.rtl ? this.w - v - w : v;
  }

  font(st: TextStyle, size: number) {
    this.c.font = `${st.italic ? 'italic ' : ''}${st.weight} ${size}px ${st.font ?? SANS}`;
  }

  measure(st: TextStyle): Measure {
    return (s, size) => {
      this.font(st, size);
      return this.c.measureText(s).width;
    };
  }

  /** Строка от начала (at — отступ от начала строки) или по центру */
  line(s: string, at: number, y: number, size: number, st: TextStyle, align: 'start' | 'end' | 'center' = 'start') {
    const { c, a } = this;
    this.font(st, size);
    c.fillStyle = st.color;
    c.direction = isRtlText(s) ? 'rtl' : 'ltr';
    c.textAlign = align === 'center' ? 'center' : (align === 'start') === a.rtl ? 'right' : 'left';
    c.textBaseline = 'alphabetic';
    c.fillText(s, this.x(at), y);
  }

  /** Подобранный текст: y — верх блока */
  block(f: Fitted, at: number, y: number, st: TextStyle, align: 'start' | 'end' | 'center' = 'start') {
    f.lines.forEach((s, i) => this.line(s, at, y + f.lh * i + (f.lh - f.size) / 2 + f.size * 0.82, f.size, st, align));
  }

  fit(s: string, st: TextStyle, o: { width: number; max: number; min: number; lines: number }): Fitted {
    return fit(s, { ...o, measure: this.measure(st), locale: this.a.lang });
  }

  fitAll(list: string[], st: TextStyle, o: { width: number; height: number; max: number; min: number; lines: number; gap: number; same?: boolean }): Fitted[] {
    return fitAll(list, { ...o, measure: this.measure(st), locale: this.a.lang });
  }

  fitPoster(list: string[], st: TextStyle, o: { width: number; height: number; max: number; min: number; lines: number; gap: number }): Fitted[] {
    return fitPoster(list, { ...o, measure: this.measure(st), locale: this.a.lang });
  }

  round(x: number, y: number, w: number, h: number, r: number) {
    const { c } = this;
    const k = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + k, y);
    c.arcTo(x + w, y, x + w, y + h, k);
    c.arcTo(x + w, y + h, x, y + h, k);
    c.arcTo(x, y + h, x, y, k);
    c.arcTo(x, y, x + w, y, k);
    c.closePath();
  }

  circle(x: number, y: number, r: number, fill?: string | CanvasGradient) {
    const { c } = this;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
  }

  /** Мягкое пятно света */
  glow(x: number, y: number, r: number, rgb: string, alpha: number) {
    const g = this.c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(0.45, `rgba(${rgb},${alpha * 0.42})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    this.c.fillStyle = g;
    this.c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /** Галочка в квадрате со стороной s */
  check(x: number, y: number, s: number, color: string, width: number) {
    const { c } = this;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(x + s * 0.18, y + s * 0.54);
    c.lineTo(x + s * 0.42, y + s * 0.76);
    c.lineTo(x + s * 0.84, y + s * 0.26);
    c.stroke();
    c.restore();
  }

  /** Зерно, как у печати: убирает «пластиковую» гладкость заливки и полосы на градиенте */
  grain(alpha: number, light = true) {
    const n = 160;
    const tile = document.createElement('canvas');
    tile.width = tile.height = n;
    const t = tile.getContext('2d');
    if (!t) return;
    const img = t.createImageData(n, n);
    const rnd = seeded(this.a.year + 7);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rnd();
      const on = light ? 255 : 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v > 0.5 ? on : 0;
      img.data[i + 3] = Math.abs(v - 0.5) * 2 * 255 * alpha;
    }
    t.putImageData(img, 0, 0);
    const p = this.c.createPattern(tile, 'repeat');
    if (p) {
      this.c.save();
      this.c.setTransform(1, 0, 0, 1, 0, 0);
      this.c.fillStyle = p;
      this.c.fillRect(0, 0, this.c.canvas.width, this.c.canvas.height);
      this.c.restore();
    }
  }
}
