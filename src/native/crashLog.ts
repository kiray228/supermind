/**
 * Падение приложения на Android (android/…/CrashLog.java пишет last-crash.txt): при следующем запуске —
 * в отчёт об ошибках (с моделью телефона и стеком), файл удаляется. Без этого вылет на телефоне пользователя
 * остаётся загадкой: Play Console показывает его не всегда и с опозданием.
 */
import { Capacitor } from '@capacitor/core';
import { recordError } from '../ui/errorReport';
import { launch } from '../store/session';
import { parseCrash } from './crashLogCore';

const FILE = 'last-crash.txt';

export async function reportLastCrash(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const r = await Filesystem.readFile({ path: FILE, directory: Directory.Data, encoding: Encoding.UTF8 }).catch(() => null);
    if (!r || typeof r.data !== 'string') return;
    await Filesystem.deleteFile({ path: FILE, directory: Directory.Data }).catch(() => undefined);
    const c = parseCrash(r.data);
    if (!c) return;
    const e = new Error(c.message);
    e.stack = `${c.message}\n${c.stack}`;
    // раздел — тот, где приложение закрылось, а не тот, с которого открылось заново
    recordError(e, 'crash', launch.lastView);
  } catch {
    /* нет плагина файлов — без отчёта */
  }
}
