/**
 * Фоновые звуки фокуса — синтез без файлов: каждый звук считается один раз в стерео-буфер,
 * который потом играет по кругу. Чистые функции без браузера (проверяются tests/focusSound.test.ts).
 *
 * Буфер длиннее петли на FADE секунд: хвост плавно накладывается на начало, поэтому стыка не слышно.
 * Периодичные звуки (часы, прибой, альфа-ритм) укладывают целое число периодов в длину петли.
 */

export type NoiseKind = 'none' | 'white' | 'pink' | 'brown' | 'rain' | 'storm' | 'ocean' | 'wind' | 'stream' | 'fire' | 'forest' | 'cafe' | 'clock' | 'alpha';
export type SoundKind = Exclude<NoiseKind, 'none'>;

export const SOUND_KINDS: SoundKind[] = ['rain', 'storm', 'ocean', 'wind', 'stream', 'fire', 'forest', 'cafe', 'clock', 'alpha', 'white', 'pink', 'brown'];

export const isSoundKind = (v: unknown): v is SoundKind => typeof v === 'string' && (SOUND_KINDS as string[]).includes(v);

/** Длина петли, с: чем «событийнее» звук (капли, птицы, гром), тем длиннее, чтобы повтор не узнавался */
export function loopSeconds(kind: SoundKind): number {
  switch (kind) {
    case 'storm':
    case 'forest':
    case 'cafe':
      return 24;
    case 'ocean':
      return 16;
    case 'clock':
    case 'alpha':
      return 8;
    default:
      return 12;
  }
}

const FADE = 0.5;
/** Средняя громкость (RMS) готового звука — все звуки звучат примерно одинаково громко */
export const TARGET_RMS = 0.16;
const PEAK = 0.95;

/** Повторяемый генератор случайных чисел (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Розовый шум (фильтр Пола Келлета) и коричневый — по одному отсчёту за вызов */
function noiseGen(r: () => number) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  const o = { white: 0, pink: 0, brown: 0 };
  return () => {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    br = (br + 0.02 * w) / 1.02;
    // один объект на всё время: без лишней памяти на каждый отсчёт
    o.white = w;
    o.pink = pink;
    o.brown = br * 3.5;
    return o;
  };
}

/** Однополюсный фильтр нижних частот; частоту можно менять на ходу */
function lowpass(sr: number) {
  let y = 0;
  let lastHz = -1;
  let a = 0;
  return (x: number, hz: number) => {
    // коэффициент пересчитываем, только когда частота заметно сдвинулась (exp — дорогой)
    if (Math.abs(hz - lastHz) > lastHz * 0.01) {
      lastHz = hz;
      a = Math.exp((-2 * Math.PI * hz) / sr);
    }
    y = (1 - a) * x + a * y;
    return y;
  };
}

/** Однополюсный фильтр верхних частот */
function highpass(sr: number, hz: number) {
  const lp = lowpass(sr);
  return (x: number) => x - lp(x, hz);
}

/** Плавная «случайная» кривая 0..1 из синусов, у которых в петле целое число периодов — стык незаметен */
function drift(r: () => number, loop: number, slow = 1) {
  const parts = Array.from({ length: 3 }, (_, i) => ({ k: Math.max(1, Math.round((i + 1) * slow * (0.6 + r()))), ph: r() * Math.PI * 2, w: 1 / (i + 1) }));
  const sum = parts.reduce((a, p) => a + p.w, 0);
  return (t: number) => {
    let v = 0;
    for (const p of parts) v += p.w * Math.sin((2 * Math.PI * p.k * t) / loop + p.ph);
    return 0.5 + (0.5 * v) / sum;
  };
}

/** Короткое событие (капля, щелчок, птичья трель) — добавляется к готовым отсчётам */
type Event = (out: Float32Array[], sr: number, r: () => number) => void;

function addClick(out: Float32Array, at: number, sr: number, amp: number, ms: number, r: () => number, tone = 0) {
  const dur = Math.max(2, Math.floor((sr * ms) / 1000));
  let prev = 0;
  for (let j = 0; j < dur && at + j < out.length; j++) {
    const env = Math.exp(-j / (dur / 4));
    const n = r() * 2 - 1;
    // tone > 0 — щелчок с «высотой» (часы), иначе — дифференцированный шум (капля, треск)
    const v = tone ? Math.sin((2 * Math.PI * tone * j) / sr) * 0.7 + n * 0.3 : n - prev;
    out[at + j] += v * amp * env;
    prev = n;
  }
}

/** Пузырёк ручья: синус, высота которого растёт, с быстрым затуханием */
function addBubble(out: Float32Array, at: number, sr: number, amp: number, f0: number, ms: number) {
  const dur = Math.floor((sr * ms) / 1000);
  let ph = 0;
  for (let j = 0; j < dur && at + j < out.length; j++) {
    const k = j / dur;
    ph += (2 * Math.PI * f0 * (1 + k * 1.5)) / sr;
    out[at + j] += Math.sin(ph) * amp * Math.sin(Math.PI * k) * Math.exp(-k * 3);
  }
}

/** Птичья фраза: несколько нот с подъёмом высоты и лёгкой трелью */
function addBird(out: Float32Array[], at: number, sr: number, r: () => number) {
  const notes = 2 + Math.floor(r() * 5);
  const base = 2600 + r() * 1800;
  const pan = r();
  let pos = at;
  for (let n = 0; n < notes; n++) {
    const ms = 50 + r() * 130;
    const dur = Math.floor((sr * ms) / 1000);
    const f0 = base * (0.85 + r() * 0.4);
    const sweep = (r() - 0.3) * 0.5;
    const trill = 20 + r() * 40;
    const amp = 0.05 + r() * 0.05;
    let ph = 0;
    for (let j = 0; j < dur && pos + j < out[0].length; j++) {
      const k = j / dur;
      const f = f0 * (1 + sweep * k) * (1 + 0.03 * Math.sin((2 * Math.PI * trill * j) / sr));
      ph += (2 * Math.PI * f) / sr;
      const v = Math.sin(ph) * amp * Math.sin(Math.PI * k);
      out[0][pos + j] += v * (1 - pan * 0.7);
      out[1][pos + j] += v * (0.3 + pan * 0.7);
    }
    pos += dur + Math.floor(sr * (0.02 + r() * 0.08));
  }
}

/** Раскат грома: низкий шум с быстрым нарастанием и долгим хвостом */
function addThunder(out: Float32Array[], at: number, sr: number, r: () => number) {
  const dur = Math.floor(sr * (4 + r() * 3));
  const amp = 0.5 + r() * 0.4;
  const g = noiseGen(r);
  const lp = [lowpass(sr), lowpass(sr)];
  for (let j = 0; j < dur && at + j < out[0].length; j++) {
    const t = j / sr;
    // несколько «ударов» в начале, потом раскатистое затухание
    const env = Math.min(1, t / 0.25) * Math.exp(-t / 1.6) * (1 + 0.6 * Math.sin(t * 9) * Math.exp(-t));
    const n = g().brown;
    out[0][at + j] += lp[0](n, 140) * amp * env * 6;
    out[1][at + j] += lp[1](n, 120) * amp * env * 6;
  }
}

/** Разбросать события по буферу: rate — в среднем в секунду */
function scatter(out: Float32Array[], sr: number, r: () => number, rate: number, add: (ch: number, at: number) => void) {
  const len = out[0].length;
  const count = Math.round((len / sr) * rate);
  for (let i = 0; i < count; i++) add(r() < 0.5 ? 0 : 1, Math.floor(r() * len));
}

/**
 * Посчитать звук: два канала по loopSeconds(kind) секунд, громкость выровнена (TARGET_RMS, пик не выше 0.9).
 * seed — для повторяемости (тесты); в приложении каждый раз новый.
 */
export function makeSound(kind: SoundKind, sr: number, seed = 1): [Float32Array, Float32Array] {
  const r = rng(seed);
  const loop = loopSeconds(kind);
  const len = Math.floor(sr * loop);
  const fade = Math.floor(sr * FADE);
  const total = len + fade;
  const raw = [new Float32Array(total), new Float32Array(total)];
  const ev: Event[] = [];

  // «погода» общая для обоих каналов: одинаково дышит слева и справа
  const swell = drift(r, loop, 1);
  const gust = drift(r, loop, 1.5);
  for (let ch = 0; ch < 2; ch++) {
    const g = noiseGen(rng(seed * 31 + ch * 7919 + 1));
    const lp = lowpass(sr);
    const lp2 = lowpass(sr);
    const hp = highpass(sr, kind === 'stream' ? 500 : 300);
    const d = raw[ch];
    // медленные кривые меняются плавно — считаем их раз в 64 отсчёта
    let sw = 0;
    let gu = 0;
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      if ((i & 63) === 0) {
        sw = swell(t);
        gu = gust(t);
      }
      const n = g();
      let v: number;
      switch (kind) {
        case 'white':
          v = n.white * 0.3;
          break;
        case 'pink':
          v = n.pink;
          break;
        case 'brown':
          v = n.brown;
          break;
        case 'rain':
        case 'storm':
          v = lp(hp(n.pink * 0.8 + n.brown * 0.9), 5500) * (kind === 'storm' ? 0.9 + 0.3 * gu : 1);
          break;
        case 'ocean': {
          // волна: медленно накатывает (8 с на волну), шум светлеет на гребне
          const ph = (t % 8) / 8;
          const e = Math.pow(Math.sin(Math.PI * Math.pow(ph, 0.7)), 2);
          v = lp(n.brown * 0.7 + n.pink * 0.6, 250 + 1600 * e) * (0.25 + 0.75 * e);
          break;
        }
        case 'wind': {
          const w = gu;
          v = lp2(lp(n.pink, 200 + 900 * w), 300 + 1200 * w) * (0.3 + 0.9 * w) * 2.2;
          break;
        }
        case 'stream':
          v = lp(hp(n.pink), 3500) * (0.85 + 0.3 * sw);
          break;
        case 'fire':
          v = lp(n.brown, 380) * 1.4;
          break;
        case 'forest':
          // лёгкий ветер в листве как фон для птиц
          v = lp(n.pink, 700 + 900 * gu) * (0.35 + 0.4 * gu);
          break;
        case 'cafe':
          // гул голосов: шум в полосе речи, слегка «дышит»
          v = lp2(hp(lp(n.pink, 1400)), 900) * (0.75 + 0.5 * sw) * 1.6;
          break;
        case 'clock':
          v = n.pink * 0.004;
          break;
        case 'alpha':
          // альфа-ритм 10 Гц: 200 Гц слева, 210 справа (в наушниках), плюс мягкий шум
          v = Math.sin(2 * Math.PI * (ch ? 210 : 200) * t) * 0.35 + lp(n.pink, 900) * 0.25;
          break;
      }
      d[i] = v;
    }
  }

  if (kind === 'rain' || kind === 'storm')
    ev.push((out, sr2, r2) => scatter(out, sr2, r2, kind === 'storm' ? 70 : 45, (ch, at) => addClick(out[ch], at, sr2, 0.08 + r2() * 0.35, 3 + r2() * 10, r2)));
  if (kind === 'storm')
    ev.push((out, sr2, r2) => {
      // 2–3 раската за петлю, не у самого стыка
      const n = 2 + Math.floor(r2() * 2);
      for (let k = 0; k < n; k++) addThunder(out, Math.floor(sr2 * ((loop / n) * k + 1 + r2() * (loop / n - 8))), sr2, r2);
    });
  if (kind === 'stream')
    ev.push((out, sr2, r2) => scatter(out, sr2, r2, 28, (ch, at) => addBubble(out[ch], at, sr2, 0.03 + r2() * 0.06, 350 + r2() * 900, 25 + r2() * 45)));
  if (kind === 'fire')
    ev.push((out, sr2, r2) => {
      // треск — пачками, иногда громкий «щелчок» полена
      scatter(out, sr2, r2, 9, (ch, at) => {
        const burst = 2 + Math.floor(r2() * 6);
        for (let k = 0; k < burst; k++) addClick(out[ch], at + Math.floor(sr2 * k * (0.01 + r2() * 0.05)), sr2, 0.15 + r2() * 0.5, 1 + r2() * 3, r2);
      });
      scatter(out, sr2, r2, 0.6, (ch, at) => addClick(out[ch], at, sr2, 0.9, 12, r2));
    });
  if (kind === 'forest')
    ev.push((out, sr2, r2) => {
      // фраза раз в 2–5 с
      let at = Math.floor(sr2 * r2() * 2);
      while (at < out[0].length - sr2) {
        addBird(out, at, sr2, r2);
        at += Math.floor(sr2 * (2 + r2() * 3));
      }
    });
  if (kind === 'cafe')
    ev.push((out, sr2, r2) =>
      // звон посуды и ложечек
      scatter(out, sr2, r2, 0.7, (ch, at) => addClick(out[ch], at, sr2, 0.12 + r2() * 0.12, 40 + r2() * 80, r2, 2400 + r2() * 2600)),
    );
  if (kind === 'clock')
    ev.push((out, sr2) => {
      // «тик» и «так» раз в секунду; целое число секунд в петле — ровный ход через стык
      for (let s = 0; s * sr2 < out[0].length; s++) {
        const at = Math.floor(s * sr2);
        const tone = s % 2 ? 1700 : 2200;
        addClick(out[0], at, sr2, 0.5, 14, rng(s + 1), tone);
        addClick(out[1], at, sr2, 0.5, 14, rng(s + 1), tone);
      }
    });
  for (const e of ev) e(raw, sr, r);

  // петля: хвост плавно накладывается на начало; периодичные звуки не сбиваются (хвост — продолжение периода)
  const out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  for (let ch = 0; ch < 2; ch++) {
    const d = out[ch];
    const s = raw[ch];
    for (let i = 0; i < len; i++) d[i] = s[i];
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[i] = s[i] * k + s[len + i] * (1 - k);
    }
  }
  // часы — редкие щелчки: их не сжимаем, иначе тихий фон между ними станет шипением
  normalize(out, kind !== 'clock');
  return out;
}

/**
 * Выровнять громкость: средняя — около TARGET_RMS, пик — не выше PEAK.
 * soft — редкие громкие места (раскат грома, щелчок полена) мягко сжимаются, а не делают тихим весь звук
 */
export function normalize(ch: Float32Array[], soft = true) {
  const { rms, peak } = levels(ch);
  if (!rms || !peak) return;
  if (!soft) {
    const k = Math.min(TARGET_RMS / rms, PEAK / peak);
    for (const d of ch) for (let i = 0; i < d.length; i++) d[i] *= k;
    return;
  }
  // мягкое сжатие tanh почти не трогает тихое и плавно ограничивает громкое; второй проход добирает среднюю громкость
  for (let pass = 0; pass < 2; pass++) {
    const k = TARGET_RMS / levels(ch).rms;
    for (const d of ch) for (let i = 0; i < d.length; i++) d[i] = PEAK * Math.tanh((d[i] * k) / PEAK);
  }
}

/** Средняя громкость и пик — для тестов */
export function levels(ch: Float32Array[]): { rms: number; peak: number } {
  let sum = 0;
  let peak = 0;
  let n = 0;
  for (const d of ch)
    for (let i = 0; i < d.length; i++) {
      sum += d[i] * d[i];
      peak = Math.max(peak, Math.abs(d[i]));
      n++;
    }
  return { rms: Math.sqrt(sum / Math.max(1, n)), peak };
}

// ---------- Сигнал в конце этапа ----------

export type EndSound = 'chime' | 'bell' | 'gong' | 'soft' | 'none';
export const END_SOUNDS: EndSound[] = ['chime', 'bell', 'gong', 'soft', 'none'];
export const isEndSound = (v: unknown): v is EndSound => typeof v === 'string' && (END_SOUNDS as string[]).includes(v);

/** Ноты сигнала: частота, время начала (с), громкость, затухание (с), обертоны [множитель, доля] */
export interface Tone {
  f: number;
  at: number;
  amp: number;
  decay: number;
  partials: [number, number][];
}

/**
 * Звук выполнения задачи: короткое «дзынь» из двух нот вверх (до-соль), меньше полсекунды.
 * Тихий и светлый, чтобы не надоедал, когда отмечают десяток задач подряд.
 */
export function doneTones(): Tone[] {
  return [
    { f: 1046.5, at: 0, amp: 0.11, decay: 0.32, partials: [[1, 1], [2, 0.12], [3.01, 0.04]] },
    { f: 1567.98, at: 0.075, amp: 0.13, decay: 0.55, partials: [[1, 1], [2, 0.1], [2.76, 0.05]] },
  ];
}

export function endTones(kind: EndSound): Tone[] {
  switch (kind) {
    case 'chime':
      // восходящее арпеджио колокольчика
      return [659.25, 830.61, 987.77, 1318.51].map((f, i) => ({ f, at: i * 0.17, amp: 0.2, decay: 1.9, partials: [[1, 1], [2, 0.25], [3.01, 0.1]] }));
    case 'bell':
      // один ясный удар колокола с неровными обертонами, два раза
      return [0, 1.4].map((at) => ({ f: 523.25, at, amp: 0.22, decay: 2.6, partials: [[1, 1], [2.76, 0.4], [5.4, 0.2], [8.93, 0.08]] }));
    case 'gong':
      return [{ f: 98, at: 0, amp: 0.35, decay: 4.5, partials: [[1, 1], [1.48, 0.5], [2.03, 0.35], [2.94, 0.2], [4.1, 0.1]] }];
    case 'soft':
      return [440, 554.37].map((f, i) => ({ f, at: i * 0.35, amp: 0.16, decay: 1.4, partials: [[1, 1], [2, 0.08]] }));
    case 'none':
      return [];
  }
}
