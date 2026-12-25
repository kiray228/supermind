/**
 * Раздел или окно не догрузились: сайт обновился, пока приложение было открыто, и файлов старой версии уже нет.
 * Один раз — тихо сохранить всё и перезагрузить страницу (человек вернётся на то же место, store/place.ts).
 * Не помогло или нет сети — сообщение с кнопкой (ViewBoundary, HostBoundary). Человек печатает — не дёргаем, предлагаем.
 *
 * preventDefault у vite:preloadError не вызываем: тогда Vite глотает ошибку, import() отдаёт undefined,
 * и React.lazy падает с «Cannot read properties of undefined (reading 'default')» (отчёт 61).
 */
import { t } from '../i18n/index';
import { toast } from '../store/appStore';
import { flushAll } from './appUpdate';
import { hasOverlay } from './dialogs';
import { isTextField } from './keyboard';
import { isChunkError, takeReload } from './reloadOnce';

export { isChunkError };

/** ошибки фоновой подгрузки «заранее»: раздел ещё никто не открывал — делать ничего не нужно */
const quiet = new WeakSet<object>();
/** ошибки, которыми уже занялся экран раздела */
const taken = new WeakSet<object>();
let reloading = false;

/** Подгрузить заранее: не вышло — раздел загрузится, когда его откроют */
export function preload(load: () => Promise<unknown>) {
  void load().catch((e) => {
    if (e && typeof e === 'object') quiet.add(e);
  });
}

/** Открыто окно, идёт набор текста или запись голоса — перезагрузка помешает */
function busy(): boolean {
  const el = document.activeElement;
  const typed = !!el && isTextField(el) && !!((el as HTMLInputElement).value ?? el.textContent)?.trim();
  return typed || hasOverlay() || !!document.querySelector('.nt-rec-dot');
}

/** Сохранить всё и перезагрузить */
export async function saveAndReload() {
  await flushAll().catch(() => {});
  location.reload();
}

/** Перезагрузить, если это может помочь и ничему не помешает. false — показать сообщение с кнопкой */
export function reloadForChunk(err: unknown): boolean {
  if (err && typeof err === 'object') taken.add(err);
  if (reloading) return true;
  if (busy() || !takeReload()) return false;
  reloading = true;
  void saveAndReload();
  return true;
}

/** Не загрузилось то, что не занимает весь раздел (окно, действие кнопки) */
export function chunkFailed(err: unknown) {
  if (err && typeof err === 'object') {
    if (quiet.has(err) || taken.has(err)) return;
    taken.add(err);
  }
  if (reloading) return;
  // раздел уже сам сказал, что не загрузился, и дал кнопку — второе сообщение ни к чему
  if (navigator.onLine === false || document.querySelector('.view-crash')) return;
  if (reloadForChunk(err)) return;
  toast(t('Часть приложения не загрузилась. Обновите страницу — всё сохранено'), { label: t('Обновить'), run: () => void saveAndReload() });
}

export function installChunkGuard() {
  // ошибка сначала дойдёт до того, кто загружал (экран раздела, подгрузка заранее), и только потом решаем здесь
  window.addEventListener('vite:preloadError', (e) => setTimeout(() => chunkFailed((e as Event & { payload?: unknown }).payload), 500));
}
