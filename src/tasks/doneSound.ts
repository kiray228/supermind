/**
 * Звук выполнения задачи (как в TickTick и Todoist): короткое «дзынь», когда задачу отмечают сами — кружком,
 * свайпом, в карточке, на «Сегодня», в календаре, на доске. Молчит при массовой отметке, при отметке из виджета
 * и уведомления и при синхронизации с другими устройствами (там нет касания — и звук был бы не к месту).
 *
 * Выключается в Настройках → «Задачи и напоминания» → «Звук выполнения» (prefs.doneSound === false).
 * Телефон: iPhone глушит его переключателем «Без звука» (сессия ambient, focus/audio.ts), Android — в беззвучном
 * режиме и на вибрации (спрашиваем у системы); громкость — громкость медиа.
 * Звук на телефоне и в браузере разрешён только после касания — поэтому зовём прямо из обработчика нажатия.
 */
import { Capacitor } from '@capacitor/core';
import { tasksData } from './store';

type Audio = typeof import('../focus/audio');
type Gen = typeof import('../focus/soundGen');

let mods: { audio: Audio; gen: Gen } | null = null;
let loading: Promise<{ audio: Audio; gen: Gen }> | null = null;

function load() {
  loading ??= Promise.all([import('../focus/audio'), import('../focus/soundGen')]).then(([audio, gen]) => (mods = { audio, gen }));
  return loading;
}

/** Подгрузить звуковой движок заранее (в свободное время): первое касание прозвучит сразу и в пределах жеста */
export function warmDoneSound() {
  if (mods || loading || typeof window === 'undefined') return;
  const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
  const run = () => void load().catch(() => (loading = null));
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

/** Включён ли звук (по умолчанию — да) */
export const doneSoundOn = () => tasksData()?.prefs.doneSound !== false;

let last = 0;

/** Android: в беззвучном режиме и на вибрации — молчать. Остальные — можно сразу */
function ringerOk(): Promise<boolean> | undefined {
  if (Capacitor.getPlatform() !== 'android') return undefined;
  return import('../native/widget').then((m) => m.nativeRingerQuiet()).then((quiet) => !quiet);
}

/** Сыграть звук выполнения (если включён). force — проба из настроек, даже если выключен */
export function playDoneSound(force = false) {
  if (!force && !doneSoundOn()) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  // несколько отметок за мгновение (двойное нажатие, голос, ИИ) — один звук
  const now = Date.now();
  if (now - last < 150) return;
  last = now;
  const play = (m: { audio: Audio; gen: Gen }) => m.audio.playCue(m.gen.doneTones(), 1, ringerOk());
  if (mods) return play(mods);
  void load()
    .then(play)
    .catch(() => (loading = null));
}
