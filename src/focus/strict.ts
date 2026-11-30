/** Строгий фокус: решения без зависимостей — проверяется тестами (tests/focusStrict.test.ts) */

/** Сколько можно отсутствовать, мс */
export const GRACE_MS = 20_000;

/** Одно отсутствие (см. native/focusGuard) */
export interface Away {
  from: number;
  to: number;
  excused: boolean;
}

/** Строгая рабочая фаза */
export interface StrictWork {
  start: number;
  endAt: number;
  total: number;
}

export type Verdict =
  /** ничего не случилось (чужое или старое отсутствие, экран погас, звонок, фаза уже кончилась) */
  | { kind: 'ok' }
  /** часы телефона перевели назад, пока человека не было: конец фазы сдвигается вместе с ними */
  | { kind: 'shift'; endAt: number }
  /** вышел, но вернулся вовремя */
  | { kind: 'grace' }
  /** планета рассыпалась в момент ухода */
  | { kind: 'broken'; at: number };

/** Что значит это отсутствие для идущей фазы; now — текущие часы телефона */
export function judgeAway(w: StrictWork, a: Away, now: number, graceMs = GRACE_MS): Verdict {
  if (![a.from, a.to, w.endAt].every(Number.isFinite)) return { kind: 'ok' };
  // отсутствие из прошлой сессии (приложение закрыли, а начали уже новую)
  if (a.from < w.start - 1000) return { kind: 'ok' };
  // ушёл, когда фаза уже кончилась
  if (a.from >= w.endAt) return { kind: 'ok' };
  const gone = a.to - a.from;
  // фаза кончилась раньше, чем вышли льготные секунды, — засчитана
  if (!a.excused && gone > graceMs) return w.endAt <= a.from + graceMs ? { kind: 'ok' } : { kind: 'broken', at: a.from };
  // часы ушли назад, а доказанного ухода нет: винить не за что, но и время не дарим
  if (Math.min(a.to, now) < a.from - 1000) return { kind: 'shift', endAt: now + (w.endAt - a.from) };
  return { kind: a.excused ? 'ok' : 'grace' };
}

/**
 * Осталось не может стать больше, чем было (left): часы телефона ушли назад, пока человек на экране, —
 * конец фазы сдвигается вместе с ними, иначе полноэкранный режим затянулся бы на часы. null — всё в порядке
 */
export function steadyEnd(endAt: number, left: number, now: number): number | null {
  return endAt - now > left + 2000 ? now + left : null;
}

/** Полных минут работы к моменту at: считаем по остатку — так верно и после перевода часов */
export function workedMinutes(w: StrictWork, at: number): number {
  const left = Math.min(w.total, Math.max(0, w.endAt - at));
  return Math.max(0, Math.floor((w.total - left) / 60000));
}

/** «Щит» — один раз за календарный день (день — по часам телефона) */
export const shieldReady = (usedOn: string | undefined, today: string) => usedOn !== today;

/**
 * Что делать после «Щита»: время ещё есть — фаза продолжается, вышло — засчитана.
 * Если часы успели уйти назад, остаток не больше того, что был в момент ухода.
 */
export function afterShield(b: { at: number; endAt: number }, now: number): { done: true } | { done: false; endAt: number } {
  if (now >= b.endAt) return { done: true };
  return { done: false, endAt: now < b.at ? now + (b.endAt - b.at) : b.endAt };
}

/**
 * Калитка: строгую фазу нельзя засчитать, пока не разобрано отсутствие. Таймер просыпается раньше, чем
 * нативная часть сообщит, что человек уходил, — поэтому после возвращения ждём её ответа (но не вечно:
 * если она молчит, ухода не было).
 * Отсутствие замечаем двумя способами: страница пряталась или «тик» опоздал — приложение спало.
 */
export class AwayGate {
  private until: number | null = null;
  private last: number | null = null;

  private waitMs: number;
  private gapMs: number;

  constructor(waitMs = 4000, gapMs = 5000) {
    this.waitMs = waitMs;
    this.gapMs = gapMs;
  }

  /** страница спряталась: ответа ждём с момента возвращения */
  hide() {
    this.until = Infinity;
  }

  /** вернулись: ответ должен прийти вот-вот */
  show(now: number) {
    if (this.until === Infinity) this.until = now + this.waitMs;
  }

  /** отсутствие разобрано */
  resolved(now: number) {
    this.until = null;
    this.last = now;
  }

  /** секунда прошла; true — фазу можно засчитывать */
  tick(now: number, visible: boolean): boolean {
    const gap = this.last == null ? 0 : now - this.last;
    this.last = now;
    if (this.until == null && Math.abs(gap) > this.gapMs) this.until = now + this.waitMs;
    if (!visible) {
      // спрятались без события — тоже отсутствие
      this.until ??= Infinity;
      return false;
    }
    if (this.until === Infinity) this.until = now + this.waitMs;
    if (this.until != null) {
      // часы перевели назад — не ждём дольше положенного
      this.until = Math.min(this.until, now + this.waitMs);
      if (now < this.until) return false;
      this.until = null;
    }
    return true;
  }
}
