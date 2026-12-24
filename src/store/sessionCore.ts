/**
 * Прошлый сеанс: где был человек и не закрыла ли приложение система. Чистые правила; чтение и запись — session.ts.
 *
 * Как узнаём, что приложение закрыли посреди работы: пока экран открыт, в записи стоит on: true. Свернули приложение,
 * перезагрузили или закрыли страницу — система успевает сообщить об этом, и мы пишем on: false. Процесс, убитый из-за
 * нехватки памяти или сбоя, не сообщает ничего: при следующем запуске в записи остаётся on: true.
 */

export interface Place {
  /** открытый раздел (в том числе карта — 'editor') */
  view?: string;
  /** открытая карта, заметка, цель, окно задачи */
  doc?: string;
  note?: string;
  goal?: string;
  task?: string;
}

export interface SessionRecord extends Place {
  /** начало сеанса и последняя отметка, мс */
  start: number;
  at: number;
  /** экран открыт и виден */
  on: boolean;
  /** сборка: обновление ставится поверх открытого приложения — это не вылет */
  build: string;
  /** сколько раз подряд приложение закрывалось, не проработав и минуты */
  quick: number;
}

export interface Launch {
  /** прошлый сеанс оборвала система (нехватка памяти, сбой) прямо при открытом экране */
  killed: boolean;
  /** …и так несколько раз подряд почти сразу после запуска */
  quick: number;
  /** куда вернуться; null — начать как обычно */
  place: Place | null;
  /** раздел, в котором приложение закрылось (для отчёта) */
  lastView: string;
}

/** пока экран виден, запись обновляется раз в столько мс */
export const BEAT = 30_000;
/** запись старше — телефон выключили или приложение давно закрыто: это не «только что вылетело» */
const FRESH_KILL = 5 * 60_000;
/** сеанс короче — «закрылось почти сразу» */
const SHORT = 60_000;
/** сколько помним место: вернулись в приложение позже — оно открывается как обычно */
export const KEEP_PLACE = 60 * 60_000;
/** сколько дней после вылета из-за памяти «Авто» держит лёгкий режим */
export const WEAK_FOR = 14 * 86_400_000;

const ID = /^[\w:.-]{1,80}$/;
const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : undefined);

export function parseSession(raw: string | null): SessionRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || !Number.isFinite(r.at) || !Number.isFinite(r.start)) return null;
    return {
      start: r.start as number,
      at: r.at as number,
      on: r.on === true,
      build: typeof r.build === 'string' ? r.build : '',
      quick: Number.isInteger(r.quick) && (r.quick as number) > 0 ? (r.quick as number) : 0,
      view: id(r.view),
      doc: id(r.doc),
      note: id(r.note),
      goal: id(r.goal),
      task: id(r.task),
    };
  } catch {
    return null;
  }
}

/** Что случилось с прошлым сеансом. native — приложение на телефоне: только там система убивает экран молча */
export function judge(prev: SessionRecord | null, now: number, build: string, native: boolean): Launch {
  const none: Launch = { killed: false, quick: 0, place: null, lastView: '' };
  // часы перевели назад — запись «из будущего» ничего не значит
  if (!prev || prev.at > now + 60_000) return none;
  const gap = now - prev.at;
  const killed = native && prev.on && prev.build === build && gap < FRESH_KILL;
  const quick = killed && now - prev.start < SHORT ? prev.quick + 1 : 0;
  const { view, doc, note, goal, task } = prev;
  const place: Place = {};
  if (view) place.view = view;
  if (view === 'editor' && doc) place.doc = doc;
  if (view === 'notes' && note) place.note = note;
  if (view === 'goals' && goal) place.goal = goal;
  if (task) place.task = task;
  const some = !!(place.doc || place.note || place.goal || place.task);
  // второй вылет подряд сразу после возврата на то же место: возможно, его и вызывает это место — не возвращаемся
  return { killed, quick, place: some && gap < KEEP_PLACE && quick < 2 ? place : null, lastView: view ?? '' };
}

/** Память о вылетах: «Авто» в «Движении» держит лёгкий режим две недели после последнего */
export function parseKill(raw: string | null, now: number): boolean {
  const at = Number(raw);
  return !!raw && Number.isFinite(at) && at <= now + 60_000 && now - at < WEAK_FOR;
}
