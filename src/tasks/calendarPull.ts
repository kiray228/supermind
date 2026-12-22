/**
 * Обратный путь календаря: событие, созданное из задачи, поменяли в Google Календаре или «Календаре» Apple —
 * что это значит для задачи. Модуль чистый — проверяется в Node.
 */
import { toYmd } from '../utils/mapTasks';

/** Событие SuperMind, как его записали (часть подписи в CalIndex) или как задача выглядит сейчас */
export interface EventBody {
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  rrule?: string;
}

/** Событие, как оно лежит в календаре (SmCalendar.readEvents) */
export interface RemoteEvent {
  id: string;
  title: string;
  begin: number;
  end: number;
  allDay: boolean;
  repeats?: boolean;
  calendarId?: string;
}

export interface TaskPatch {
  title?: string;
  date?: string;
  time?: string;
  duration?: number;
}

/** Что записали в прошлый раз (sig — JSON [событие, календарь]) */
export function writtenBody(sig: string | undefined): EventBody | null {
  try {
    const b = (JSON.parse(sig || 'null') as [EventBody] | null)?.[0];
    return b && typeof b.start === 'number' && typeof b.end === 'number' ? b : null;
  } catch {
    return null;
  }
}

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** День события: «на весь день» — полночь UTC, со временем — местный день */
const dayOf = (ms: number, allDay: boolean) => (allDay ? new Date(ms).toISOString().slice(0, 10) : toYmd(new Date(ms)));

/**
 * Правка в календаре → правка задачи; null — менять нечего.
 * last — что записали мы, now — задача сейчас. Поле, которое с тех пор поменяли и в SuperMind, остаётся за SuperMind.
 * У повторяющейся задачи переносим только время и название: перенос всей серии на другой день — это уже другое правило.
 */
export function pullPatch(last: EventBody, now: EventBody, remote: RemoteEvent): TaskPatch | null {
  const patch: TaskPatch = {};
  const title = remote.title.trim();
  if (title && title !== last.title.trim() && now.title === last.title) patch.title = title;

  const untouched = now.start === last.start && now.end === last.end && now.allDay === last.allDay;
  const length = Math.round((remote.end - remote.begin) / 60000);
  const moved = remote.begin !== last.start || remote.allDay !== last.allDay;
  const resized = !remote.allDay && length > 0 && length !== Math.round((last.end - last.start) / 60000);
  if (untouched && (moved || resized)) {
    const date = dayOf(remote.begin, remote.allDay);
    const series = !!last.rrule || !!remote.repeats;
    if (!series) {
      if (moved) {
        patch.date = date;
        patch.time = remote.allDay ? undefined : hhmm(remote.begin);
      }
      if (remote.allDay) patch.duration = undefined;
      else if (resized || last.allDay) patch.duration = length > 0 ? length : undefined;
    } else if (!remote.allDay && !last.allDay && date === dayOf(last.start, false)) {
      if (moved) patch.time = hhmm(remote.begin);
      if (resized) patch.duration = length;
    }
  }
  return Object.keys(patch).length ? patch : null;
}

/** Подождать и проверить ещё раз, прежде чем считать событие удалённым: аккаунт мог как раз обновляться */
export const GONE_WAIT_MS = 60_000;

/**
 * Каких событий больше нет, потому что их удалил человек. Пропали почти все сразу или нет самого календаря —
 * это отключённый аккаунт или его повторная загрузка, а не удаление: задачи не трогаем.
 */
export function deletedByHand(missing: { taskId: string; at?: string }[], total: number, calendars: Set<string>): string[] {
  if (missing.length > 3 && missing.length > total / 2) return [];
  return missing.filter((m) => !!m.at && calendars.has(m.at)).map((m) => m.taskId);
}
