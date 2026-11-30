/**
 * Отметки «Выполнено», которые сейчас показываются галочкой: данные меняются через долю секунды.
 * Очередь живёт вне строк — отметка не теряется, если строка или весь раздел исчезли раньше.
 */
interface Markable {
  date?: string;
  repeat?: unknown;
  done: boolean;
  wontDo?: boolean;
  deleted?: unknown;
}

export interface DoneQueueDeps {
  get: (id: string) => Markable | undefined;
  /** отметить задачу в данных */
  mark: (id: string) => void;
  /** сколько показывать галочку, мс */
  hold: number;
  /** обёртка вокруг изменения данных: плавно убирает исчезнувшую строку. Обязана вызвать apply */
  around?: (id: string, apply: () => void) => void;
}

export function createDoneQueue({ get, mark, hold, around }: DoneQueueDeps) {
  const items = new Map<string, { date?: string; trashed: boolean; timer: ReturnType<typeof setTimeout> }>();
  /** только что отмеченные: до какого времени не принимать нажатие */
  const fresh = new Map<string, number>();
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());

  const settle = (id: string, smooth: boolean) => {
    const it = items.get(id);
    if (!it) return;
    clearTimeout(it.timer);
    items.delete(id);
    const x = get(id);
    // пока рисовалась галочка, задачу могли отметить, удалить или перейти к следующему повтору (другое устройство):
    // повторная отметка сняла бы выполнение или закрыла чужой повтор
    // (в корзине задачу тоже можно отметить — важно, что её удалили или вернули именно за это время)
    const ok = !!x && !x.done && !x.wontDo && !!x.deleted === it.trashed && !(x.repeat && x.date !== it.date);
    const apply = () => {
      emit();
      if (!ok) return;
      fresh.set(id, Date.now() + hold);
      mark(id);
    };
    if (ok && smooth && around) around(id, apply);
    else apply();
  };

  return {
    has: (id: string) => items.has(id),
    /** отметка ставится или только что поставлена: второе касание двойного нажатия не снимает её и не закрывает следующий повтор */
    busy(id: string): boolean {
      if (items.has(id)) return true;
      const until = fresh.get(id);
      if (until === undefined) return false;
      // часы перевели назад — не ждать
      if (Date.now() < until && until - Date.now() <= hold) return true;
      fresh.delete(id);
      return false;
    },
    /** поставить отметку; false — она уже ставится (повторное нажатие) */
    begin(id: string): boolean {
      if (items.has(id)) return false;
      const x = get(id);
      items.set(id, { date: x?.date, trashed: !!x?.deleted, timer: setTimeout(() => settle(id, true), hold) });
      emit();
      return true;
    },
    /** записать все отметки сейчас (приложение сворачивают или закрывают) */
    flush() {
      for (const id of [...items.keys()]) settle(id, false);
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
  };
}
