/**
 * Действия из виджетов, которые нельзя потерять: задачи, траты, заметки, отметки, переносы и «Поделиться».
 * Нативная очередь очищается раньше, чем приложение всё сохранит, поэтому забранное сразу пишется в журнал
 * на этом устройстве (INBOX_KEY, не синхронизируется) и уходит оттуда только после успешного сохранения.
 * Не успели — применится при следующем запуске. Переходы (открыть…, поиск, голос, таймер фокуса) в журнал не попадают.
 * У каждой записи метка владельца: записанное одним человеком не попадёт в данные другого.
 * Здесь только логика — хранилища подключает widgetApply.ts, проверяется тестами.
 */
import type { PendingAction } from './widget';
import { r2, sortedAccounts, type FinanceData } from '../finance/model';
import { curDec } from './widgetCore';

/** «sync:» — служебный ключ: не уходит в облако и резервные копии (store/kv.ts) */
export const INBOX_KEY = 'sync:widget-inbox';
const SEEN_MAX = 500;

const RECORDS = ['complete', 'habit', 'add_task', 'add_note', 'add_tx', 'move_overdue', 'share'] as const;
export type RecordType = (typeof RECORDS)[number];
export type RecordAction = Extract<PendingAction, { type: RecordType }>;

export interface InboxEntry {
  /** ключ «тип:uid» — повторно доставленное действие узнаётся по нему */
  k: string;
  /** uid действия (если не прислали — свой): из него id записи */
  uid: string;
  /** чьё действие */
  own: string;
  a: RecordAction;
  /** валюта, в которой введена трата */
  cur?: string;
}

export interface Inbox {
  v: 1;
  items: InboxEntry[];
  /** ключи последних выполненных действий */
  seen: string[];
}

export const isRecord = (a: PendingAction): a is RecordAction => (RECORDS as readonly string[]).includes(a.type);

export function normalizeInbox(raw: unknown): Inbox {
  const x = (raw && typeof raw === 'object' ? raw : {}) as Partial<Inbox>;
  return {
    v: 1,
    items: (Array.isArray(x.items) ? x.items : []).filter((e) => e && typeof e.k === 'string' && typeof e.uid === 'string' && typeof e.own === 'string' && e.a && isRecord(e.a)),
    seen: (Array.isArray(x.seen) ? x.seen : []).filter((s) => typeof s === 'string'),
  };
}

// ---------- Чьи действия ----------

export interface Owner {
  /** короткая метка того, чьи данные на устройстве (без личных данных) */
  tag: string;
  /** данные открыты: человек вошёл или на iPhone пользуется приложением без аккаунта */
  open: boolean;
  /** можно записывать: данные аккаунта уже получены с сервера хотя бы раз */
  ready: boolean;
}

/** Аккаунта ещё не было: при первом входе данные устройства переходят в аккаунт, и действия — вместе с ними */
export const LOCAL_OWNER = 'local';

/** Короткая метка из id аккаунта (хеш cyrb53): одинаковая после выхода и нового входа */
export function ownTag(userId: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const ch of 'supermind-widget:' + userId) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * Владелец данных на устройстве. После выхода данные остаются на телефоне, поэтому метка прежняя, но доступ закрыт:
 * виджеты пустые, действия ждут входа этого же человека.
 */
export function widgetOwner(
  account: { user?: { id?: string } } | null | undefined,
  meta: { userId?: string; lastSync?: number; cursor?: number } | null | undefined,
  localOnly: boolean,
): Owner {
  const id = account?.user?.id ?? meta?.userId;
  const open = !!account || localOnly;
  // при входе сначала пишется аккаунт, потом meta: до этого в ней синхронизация прежнего человека
  const same = !meta?.userId || meta.userId === id;
  return { tag: id ? ownTag(id) : LOCAL_OWNER, open, ready: account ? same && !!(meta?.lastSync || meta?.cursor) : open };
}

// ---------- Журнал ----------

/** Разобрать забранные действия: записи — в журнал (повторно доставленные пропускаются), остальное — выполнить сейчас */
export function takeActions(box: Inbox, actions: PendingAction[], owner: Owner, newId: () => string): { box: Inbox; direct: PendingAction[] } {
  const items = box.items.slice();
  const seen = box.seen.slice();
  const known = new Set([...seen, ...items.map((e) => e.k)]);
  const direct: PendingAction[] = [];
  for (const a of actions) {
    if (!a || typeof a !== 'object' || typeof a.type !== 'string') continue;
    const own = typeof a.own === 'string' && /^[\w-]{1,40}$/.test(a.own) && a.own !== LOCAL_OWNER ? a.own : owner.tag;
    const given = typeof a.uid === 'string' && /^[\w-]{4,64}$/.test(a.uid) ? a.uid : null;
    const k = given ? `${a.type}:${given}` : null;
    if (k && known.has(k)) continue;
    if (k) known.add(k);
    if (isRecord(a)) {
      const uid = given ?? newId();
      items.push({ k: k ?? `${a.type}:${uid}`, uid, own, a });
    } else {
      // нажатое другим человеком не запускает таймер фокуса; остальные переходы безвредны, но без входа
      // их нет: окно открылось бы поверх экрана входа с данными прежнего человека
      if (a.type === 'focus' ? own === owner.tag : owner.open) direct.push(a);
      if (k) seen.push(k);
    }
  }
  return { box: { v: 1, items, seen: seen.slice(-SEEN_MAX) }, direct };
}

export interface InboxDeps {
  load(): Promise<unknown>;
  store(box: Inbox): Promise<void>;
  owner(): Promise<Owner>;
  /** в журнале есть действия с прошлого раза: перечитать разделы (могли прийти данные аккаунта) */
  refresh(): Promise<void>;
  /** записать в журнал до применения то, что делает повтор безопасным (день повтора, валюта) */
  prepare(e: InboxEntry): Promise<InboxEntry>;
  /** 'wait' — пока нельзя (нет счёта): остаётся в журнале */
  apply(e: InboxEntry): Promise<'done' | 'wait'>;
  /** сохранить изменённое; возвращает типы действий, которые сохранить не удалось */
  save(done: InboxEntry[]): Promise<RecordType[]>;
  newId(): string;
}

export interface RunResult {
  done: InboxEntry[];
  waiting: InboxEntry[];
  /** ошибка действия или сохранения: повторим позже */
  failed: InboxEntry[];
}

export function createInbox(deps: InboxDeps) {
  let box: Inbox | null = null;
  let owner: Owner | null = null;
  /** ключи только что забранных действий */
  let fresh = new Set<string>();
  /** применённые за этот запуск: если не удалось только сохранить, второй раз их не выполнять */
  const applied = new Set<string>();

  // не записалось — журнал остаётся в памяти до следующей попытки
  const keep = () => deps.store(box!).catch(() => {});
  const mine = (e: InboxEntry, o: Owner) => (e.own === o.tag || e.own === LOCAL_OWNER) && (o.ready || (o.open && e.a.type === 'share'));

  return {
    size: () => box?.items.length ?? 0,
    owner: () => owner,

    /** До очистки нативной очереди: журнал прочитан, владелец известен (ошибка здесь ничего не теряет) */
    async open() {
      box ??= normalizeInbox(await deps.load());
      owner = await deps.owner();
    },

    /** Забранные действия — сразу в журнал; возвращает переходы */
    async take(actions: PendingAction[]): Promise<PendingAction[]> {
      const before = new Set(box!.items.map((e) => e.k));
      const r = takeActions(box!, actions, owner!, deps.newId);
      box = r.box;
      fresh = new Set(box.items.filter((e) => !before.has(e.k)).map((e) => e.k));
      if (actions.length) await keep();
      return r.direct;
    },

    /** Применить всё, что можно сейчас, сохранить и убрать сохранённое из журнала */
    async run(): Promise<RunResult> {
      const out: RunResult = { done: [], waiting: [], failed: [] };
      const o = owner!;
      let todo = box!.items.filter((e) => mine(e, o));
      // перечитать не вышло — старые действия подождут: без свежих данных их легко применить не к тому
      if (todo.some((e) => !fresh.has(e.k)) && !(await deps.refresh().then(() => true, () => false))) todo = todo.filter((e) => fresh.has(e.k));
      fresh = new Set();
      if (!todo.length) return out;

      const ready = new Map<string, InboxEntry>();
      let changed = false;
      for (const e of todo) {
        const p = { ...(await deps.prepare(e).catch(() => e)), own: o.tag };
        changed ||= JSON.stringify(p) !== JSON.stringify(e);
        ready.set(e.k, p);
      }
      box = { ...box!, items: box!.items.map((e) => ready.get(e.k) ?? e) };
      if (changed) await keep();

      /** задачи, которые не удалось создать: отметка и перенос ждут вместе с ними */
      const blocked = new Set<string>();
      for (const e of ready.values()) {
        const a = e.a;
        try {
          // аккаунт сменился, пока применяли, — остальное ждёт своего владельца
          const now = await deps.owner();
          if (now.tag !== o.tag || !mine(e, now)) continue;
          if ((a.type === 'complete' && blocked.has(a.id)) || (a.type === 'move_overdue' && Array.isArray(a.ids) && a.ids.some((id) => blocked.has(id)))) {
            out.failed.push(e);
            continue;
          }
          // у созданных записей свой id — их повтор безопасен всегда
          if (!a.type.startsWith('add_') && applied.has(e.k)) out.done.push(e);
          else if ((await deps.apply(e)) === 'wait') out.waiting.push(e);
          else {
            applied.add(e.k);
            out.done.push(e);
          }
        } catch {
          if (a.type === 'add_task') blocked.add('w-' + e.uid);
          out.failed.push(e);
        }
      }

      if (out.done.length) {
        const bad = new Set<RecordType>(await deps.save(out.done).catch(() => [...RECORDS]));
        // «Поделиться» ничего не сохраняет: окно уже показано
        const unsaved = out.done.filter((e) => e.a.type !== 'share' && bad.has(e.a.type));
        out.failed.push(...unsaved);
        out.done = out.done.filter((e) => !unsaved.includes(e));
        const gone = new Set(out.done.map((e) => e.k));
        box = { v: 1, items: box!.items.filter((e) => !gone.has(e.k)), seen: [...box!.seen, ...gone].slice(-SEEN_MAX) };
        await keep();
      }
      return out;
    },
  };
}

// ---------- Проверка действий ----------

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Настоящая дата 'YYYY-MM-DD' */
export function isYmd(s: unknown): s is string {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m || +m[1] < 1970) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}

/** Когда нажали: не в будущем и не раньше чем год назад, иначе — сейчас */
export function actionTime(at: unknown, now = Date.now()): number {
  return typeof at === 'number' && Number.isFinite(at) && at <= now && at > now - 366 * 86400000 ? at : now;
}

const text = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

/** Задача из виджета: название буквально, без разбора даты и времени из текста; null — названия нет */
export function widgetTask(e: InboxEntry, now = Date.now()): { id: string; title: string; date?: string; createdAt: number } | null {
  if (e.a.type !== 'add_task') return null;
  const title = text(e.a.title, 500);
  if (!title) return null;
  return { id: 'w-' + e.uid, title, ...(isYmd(e.a.date) ? { date: e.a.date } : {}), createdAt: actionTime(e.a.at, now) };
}

export interface WidgetTx {
  type: 'expense';
  amount: number;
  accountId: string;
  categoryId?: string;
  date: string;
  time: string;
  note?: string;
}

/**
 * Трата из виджета. null — сумма неверная; 'wait' — нет ни одного подходящего счёта.
 * Счёт исчез, в архиве или в другой валюте — первый подходящий; категория исчезла — без категории.
 */
export function widgetTx(d: FinanceData, e: InboxEntry, now = Date.now()): WidgetTx | 'wait' | null {
  if (e.a.type !== 'add_tx') return null;
  const a = e.a;
  const cur = e.cur ?? d.prefs.mainCurrency;
  if (typeof a.amount !== 'number' || !Number.isFinite(a.amount) || a.amount <= 0 || a.amount > 1e12) return null;
  const amount = curDec(cur) ? r2(a.amount) : Math.round(a.amount);
  if (!(amount > 0)) return null;
  const accounts = sortedAccounts(d).filter((x) => x.currency === cur);
  const account = accounts.find((x) => x.id === a.accountId) ?? accounts[0];
  if (!account) return 'wait';
  const at = new Date(actionTime(a.at, now));
  const note = text(a.note, 200);
  return {
    type: 'expense',
    amount,
    accountId: account.id,
    ...(d.categories.some((c) => c.id === a.categoryId && c.kind === 'expense') ? { categoryId: a.categoryId } : {}),
    date: isYmd(a.date) ? a.date : `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`,
    time: typeof a.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) ? a.time : `${pad2(at.getHours())}:${pad2(at.getMinutes())}`,
    ...(note ? { note } : {}),
  };
}

/** Запись с этим id уже есть (в том числе в корзине) или удалена навсегда — второй раз не создавать */
export const alreadyMade = (list: { id: string }[], gone: Record<string, number> | undefined, id: string) => !!gone?.[id] || list.some((x) => x.id === id);

// ---------- Перенос просроченных ----------

/** id отдельной задачи, в которую вынесен повтор серии: по нему отметка «выполнено» из виджета находит эту задачу */
export const movedCopyId = (uid: string, seriesId: string) => `w-${uid}.${seriesId}`;
export const isMovedCopy = (id: string, seriesId: string) => id.startsWith('w-') && id.endsWith('.' + seriesId);

/**
 * Android: через сколько мс снова спросить очередь (consumePending → wait). Пока в виджете открыта полоска
 * «Отменить», приложение в фоне не забирает это действие и всё после него. 0 — спрашивать не нужно.
 * Время с запасом: полоска к этому моменту точно закрыта; не больше 3 минут (полоска видна 2)
 */
export function holdDelay(wait: unknown): number {
  if (typeof wait !== 'number' || !Number.isFinite(wait) || wait <= 0) return 0;
  return Math.min(wait, 180_000) + 700;
}
