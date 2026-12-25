/**
 * Свои события в календаре телефона. Один и тот же календарь (iCloud, Google) виден на всех устройствах
 * человека, а номера событий у каждого устройства свои — поэтому событие узнаём по ссылке на задачу:
 * не создаём второе на втором устройстве и не показываем его рядом с самой задачей.
 * Модуль чистый — проверяется в Node.
 */

/** Событие SuperMind из календаря (SmCalendar.ownEvents) */
export interface OwnEvent {
  id: string;
  /** задача, из которой создано; нет — сервер календаря не сохранил ссылку, узнали по подписи «— SuperMind» */
  taskId?: string;
  title: string;
  begin: number;
  allDay: boolean;
  /** номер на сервере календаря — одинаковый на всех устройствах */
  uid?: string;
}

/**
 * Что записано с этого устройства: задача → событие. sig — содержимое события; пусто — записать заново.
 * cal — выбранный календарь ('' — основной), at — где событие лежит на самом деле, gone — когда не нашли его впервые
 */
export type CalIndex = Record<string, { id: string; sig: string; cal?: string; at?: string; gone?: number }>;

/** Как задача выглядит в календаре */
export interface EventFace {
  title: string;
  start: number;
  allDay: boolean;
}

const looks = (e: OwnEvent, f: EventFace | null | undefined) => !!f && e.title === f.title && e.begin === f.start && e.allDay === f.allDay;
/** Каким событие записали в прошлый раз (sig — JSON [событие, календарь]) */
function written(sig: string | undefined): EventFace | null {
  try {
    const f = (JSON.parse(sig || 'null') as [EventFace] | null)?.[0];
    return f ? { title: f.title, start: f.start, allDay: f.allDay } : null;
  } catch {
    return null;
  }
}
const same = (a: OwnEvent, b: OwnEvent) => a.title === b.title && a.begin === b.begin && a.allDay === b.allDay;
/** Порядок, одинаковый на всех устройствах: два устройства убирают один и тот же повтор, а не разные */
const byUid = (a: OwnEvent, b: OwnEvent) => {
  const x = a.uid ?? a.id;
  const y = b.uid ?? b.id;
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * Сверить записанное с календарём: события, которые уже создало другое устройство (или прежняя установка), — взять себе,
 * сменившиеся номера — обновить. Меняет idx, возвращает номера лишних копий.
 * faces — все задачи этого человека (и удалённые): события чужих задач в общем календаре семьи сюда не попадают.
 * Копия — только то же название в то же время: событие, которое человек сам скопировал на другой день, не трогаем.
 */
export function reconcile(idx: CalIndex, own: OwnEvent[], faces: Map<string, EventFace | null>, cal: string): string[] {
  const extra: string[] = [];
  const linked = new Map<string, OwnEvent[]>();
  const loose: OwnEvent[] = [];
  for (const e of own) {
    if (!e.taskId) loose.push(e);
    else if (faces.has(e.taskId)) linked.set(e.taskId, [...(linked.get(e.taskId) ?? []), e]);
  }
  for (const [taskId, list] of linked) {
    list.sort(byUid);
    const cur = idx[taskId];
    const face = faces.get(taskId);
    const alike = list.find((e) => looks(e, face)) ?? (cur && list.find((e) => looks(e, written(cur.sig))));
    // записанного события больше нет, а похожих нет тоже: его убрали руками, а копия на другой день — дело человека
    const mine = cur ? (list.find((e) => e.id === cur.id) ?? alike) : (alike ?? list[0]);
    if (!mine) continue;
    const twins = list.filter((e) => same(e, mine));
    const keep = twins[0];
    extra.push(...twins.slice(1).map((e) => e.id));
    if (cur?.id === keep.id) continue;
    // копия того же события — содержимое уже наше; событие другого устройства или прежней установки — записать заново
    idx[taskId] = { id: keep.id, sig: cur && (cur.id === mine.id || looks(mine, written(cur.sig))) ? cur.sig : '', cal: cur?.cal ?? cal };
  }
  if (loose.length) {
    const known = new Set(own.map((e) => e.id));
    const taken = new Set(Object.values(idx).map((e) => e.id));
    const free = loose.filter((e) => !taken.has(e.id)).sort(byUid);
    for (const [taskId, face] of faces) {
      const cur = idx[taskId];
      if (!face || (cur && known.has(cur.id))) continue;
      const i = free.findIndex((e) => looks(e, face) || looks(e, written(cur?.sig)));
      if (i < 0) continue;
      idx[taskId] = { id: free.splice(i, 1)[0].id, sig: cur?.sig ?? '', cal: cur?.cal ?? cal };
    }
  }
  return extra;
}

/**
 * Событие телефона — это наша задача: сама задача уже на экране, второй раз не показываем.
 * Копию на другой день и событие чужой задачи из общего календаря — показываем.
 */
export function isTaskEvent(
  e: { eventId: string; title: string; begin: number; allDay: boolean; taskId?: string; mark?: boolean },
  ids: Set<string>,
  face: (taskId: string) => (EventFace & { repeats: boolean }) | null,
  byTitle: (title: string) => (EventFace & { repeats: boolean })[],
): boolean {
  if (ids.has(e.eventId)) return true;
  const list = e.taskId ? [face(e.taskId)] : e.mark ? byTitle(e.title) : [];
  return list.some((f) => !!f && f.title === e.title && f.allDay === e.allDay && (f.repeats || f.start === e.begin));
}
