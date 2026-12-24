/**
 * Звук фокуса: фоновый звук по кругу и сигнал в конце этапа (Web Audio, синтез — focus/soundGen).
 *
 * Почему раньше звук мог молчать и что здесь против этого:
 * - телефон пускает звук только после касания: звуковой контекст, созданный без касания (таймер продолжился после
 *   перезапуска), стоял «на паузе» навсегда. Теперь любое касание и возврат в приложение будят его снова;
 * - iPhone глушил Web Audio переключателем «Без звука»: пока играет фоновый звук, сессия звука — «playback»
 *   (как у музыки), без него — обычная;
 * - после звонка или блокировки iPhone контекст «прерван» — при возврате он запускается заново.
 */
import { endTones, makeSound, type EndSound, type SoundKind, type Tone } from './soundGen';

type AudioSessionNav = Navigator & { audioSession?: { type: string } };
type AC = typeof AudioContext;

let ctx: AudioContext | null = null;
let hooked = false;

function setSession(type: 'playback' | 'ambient' | 'auto') {
  try {
    const s = (navigator as AudioSessionNav).audioSession;
    if (s && s.type !== type) s.type = type;
  } catch {
    /* нет такой настройки (не iPhone) */
  }
}

/** Разбудить контекст: на телефоне сработает только из касания — поэтому зовём при каждом касании */
function wake() {
  if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
}

function hook() {
  if (hooked || typeof document === 'undefined') return;
  hooked = true;
  const kick = () => {
    if (cur || pendingEnd) wake();
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, kick, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wake();
  });
}

export function audioCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext;
      if (!C) return null;
      ctx = new C();
      hook();
    }
    wake();
    return ctx;
  } catch {
    return null;
  }
}

/** Звук на телефоне сейчас реально играет (контекст запущен) */
export const audioRunning = () => ctx?.state === 'running';

// ---------- Фоновый звук ----------

const GEN_RATE = 24000;

/** Посчитанные звуки (до звукового контекста — их можно готовить заранее); держим не больше трёх, каждый — несколько мегабайт */
const ready = new Map<SoundKind, [Float32Array, Float32Array]>();
function samples(kind: SoundKind): [Float32Array, Float32Array] {
  const have = ready.get(kind);
  if (have) {
    ready.delete(kind);
    ready.set(kind, have);
    return have;
  }
  // 24 кГц хватает шуму и природе, а считать вдвое быстрее; до частоты устройства звук растянет сам Web Audio
  const made = makeSound(kind, GEN_RATE, (Math.random() * 2 ** 31) | 0);
  ready.set(kind, made);
  while (ready.size > 3) ready.delete(ready.keys().next().value!);
  return made;
}

function bufferFor(a: AudioContext, kind: SoundKind): AudioBuffer {
  const [l, r] = samples(kind);
  const b = a.createBuffer(2, l.length, GEN_RATE);
  b.getChannelData(0).set(l);
  b.getChannelData(1).set(r);
  return b;
}

/** Посчитать звук заранее, в свободное время (открыли «Фокус»): по нажатию он зазвучит сразу */
export function prepareSound(kind: SoundKind) {
  if (ready.has(kind)) return;
  const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
  const run = () => void samples(kind);
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 400);
}

/** Громкость ползунка 0..1 → усиление (на слух ровнее, чем линейно) */
export const gainOf = (v: number) => Math.max(0, Math.min(1, v)) ** 2;

let cur: { kind: SoundKind; src: AudioBufferSourceNode; gain: GainNode } | null = null;
let sessionTimer: ReturnType<typeof setTimeout> | undefined;

/** Что сейчас играет */
export const playingSound = (): SoundKind | null => cur?.kind ?? null;

/** Играть звук kind по кругу (тот же — только поправить громкость) */
export function playSound(kind: SoundKind, volume: number) {
  if (cur?.kind === kind) {
    soundVolume(volume);
    wake();
    return;
  }
  stopSound();
  const a = audioCtx();
  if (!a) return;
  clearTimeout(sessionTimer);
  setSession('playback');
  try {
    const src = a.createBufferSource();
    src.buffer = bufferFor(a, kind);
    src.loop = true;
    const gain = a.createGain();
    gain.gain.setValueAtTime(0, a.currentTime);
    gain.gain.linearRampToValueAtTime(gainOf(volume), a.currentTime + 0.8);
    src.connect(gain).connect(a.destination);
    src.start();
    cur = { kind, src, gain };
  } catch {
    cur = null;
  }
}

export function soundVolume(volume: number) {
  if (cur && ctx) cur.gain.gain.setTargetAtTime(gainOf(volume), ctx.currentTime, 0.05);
}

/** Плавно выключить фоновый звук */
export function stopSound(fade = 0.4) {
  const c = cur;
  cur = null;
  if (!c || !ctx) return;
  const t = ctx.currentTime;
  try {
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setValueAtTime(c.gain.gain.value, t);
    c.gain.gain.linearRampToValueAtTime(0, t + fade);
    c.src.stop(t + fade + 0.05);
  } catch {
    /* уже остановлен */
  }
  // музыке других приложений — снова можно играть, когда хвост затих
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => !cur && setSession('auto'), (fade + 0.2) * 1000);
}

// ---------- Сигнал в конце этапа ----------

let pendingEnd = false;

/** Сыграть ноты сейчас (контекст уже запущен) */
function playTones(a: AudioContext, tones: Tone[], volume: number, lead = 0.05) {
  const t0 = a.currentTime + lead;
  for (const tone of tones) {
    const t = t0 + tone.at;
    for (const [mult, share] of tone.partials) {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'sine';
      o.frequency.value = tone.f * mult;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, tone.amp * share * volume), t + 0.012);
      // высокие обертоны гаснут быстрее — звучит как настоящий металл
      g.gain.exponentialRampToValueAtTime(0.0001, t + tone.decay / Math.sqrt(mult));
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + tone.decay + 0.1);
    }
  }
}

/** Сыграть сигнал. Контекст спит (не было касания) — сыграть, как только проснётся, но не позже чем через 3 с */
export function playEnd(kind: EndSound, volume = 1) {
  const tones = endTones(kind);
  if (!tones.length) return;
  const a = audioCtx();
  if (!a) return;
  const run = () => {
    pendingEnd = false;
    playTones(a, tones, volume);
  };
  if (a.state === 'running') return run();
  pendingEnd = true;
  const started = Date.now();
  void a
    .resume()
    .then(() => {
      if (pendingEnd && Date.now() - started < 3000) run();
    })
    .catch(() => {});
}

// ---------- Короткие звуки интерфейса (выполнили задачу) ----------

let cueTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Короткий звук отклика на касание. Зовётся прямо из обработчика касания — так телефон разрешает звук.
 * iPhone: сессия «ambient» — переключатель «Без звука» его глушит, а музыка других приложений не прерывается
 * (если сейчас играет фоновый звук фокуса, сессию не трогаем). Контекст не проснулся за 0,4 с — промолчать:
 * запоздалый звук хуже, чем никакого. ready — проверка перед самим звуком (Android: беззвучный режим).
 */
export function playCue(tones: Tone[], volume = 1, ready?: Promise<boolean>) {
  const a = audioCtx();
  if (!a || !tones.length) return;
  const started = Date.now();
  const run = () => {
    if (Date.now() - started > 400) return;
    if (!cur) {
      clearTimeout(cueTimer);
      setSession('ambient');
      const len = Math.max(...tones.map((x) => x.at + x.decay)) + 0.3;
      cueTimer = setTimeout(() => !cur && setSession('auto'), len * 1000);
    }
    playTones(a, tones, volume, 0.01);
  };
  const go = () => (ready ? void ready.then((ok) => ok && run()).catch(() => {}) : run());
  if (a.state === 'running') return go();
  void a
    .resume()
    .then(go)
    .catch(() => {});
}
