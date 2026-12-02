/**
 * Цифровой блок: чистые редукторы ввода (без DOM — проверяются тестами).
 * Клавиши — как на блоке: '0'…'9', ':', ',', '000', '⌫', '+', '−', '×', '÷'.
 * С клавиатуры компьютера приходят 'Backspace', '-', '*', '/', '.' — они понимаются так же.
 */

export type Key = string;

/** Клавиша компьютера → клавиша блока; лишнее — '' */
export function keyOf(k: string): Key {
  if (/^\d$/.test(k)) return k;
  const map: Record<string, string> = { Backspace: '⌫', '⌫': '⌫', '-': '−', '−': '−', '+': '+', '*': '×', '×': '×', '/': '÷', '÷': '÷', '.': ',', ',': ',', ':': ':', '000': '000' };
  return map[k] ?? '';
}

// ================= Время =================

export interface TimeInput {
  /** набранные цифры ЧЧММ, без двоеточия: '', '1', '09', '183', '1832' */
  digits: string;
}
export interface TimeState extends TimeInput {
  /** что показать на табло: '09:––' */
  text: string;
  /** минуты от 00:00, как только набраны часы: «18» → 18:00, «183» → 18:30 */
  minutes?: number;
  /** набраны все четыре цифры */
  done: boolean;
  /** клавиша не подходит (24 часа, 60 минут) — ввод не изменился */
  bad?: boolean;
}

const DASH = '–';

export function timeText(digits: string): string {
  const p = (digits + DASH.repeat(4)).slice(0, 4);
  return `${p.slice(0, 2)}:${p.slice(2)}`;
}

function timeState(digits: string, bad?: boolean): TimeState {
  const n = digits.length;
  const minutes = n >= 2 ? +digits.slice(0, 2) * 60 + (n === 3 ? +digits[2] * 10 : n === 4 ? +digits.slice(2) : 0) : undefined;
  return { digits, text: timeText(digits), minutes, done: n === 4, ...(bad ? { bad } : {}) };
}

/**
 * Набор времени: часы 00–23, минуты 00–59. «9» — это уже часы: «09:––» и дальше минуты.
 * «1832» → 18:32 (точная минута допустима). Неверная клавиша не принимается (bad).
 */
export function timeKey(s: TimeInput, key: string): TimeState {
  const k = keyOf(key);
  let d = s.digits.replace(/\D/g, '').slice(0, 4);
  if (k === '⌫') return timeState(d.slice(0, -1));
  if (k === ':') {
    if (d.length === 1) return timeState('0' + d);
    return timeState(d, d.length === 0);
  }
  if (!/^\d$/.test(k)) return timeState(d, true);
  // всё набрано — новая цифра начинает заново
  if (d.length === 4) d = '';
  const v = +k;
  switch (d.length) {
    case 0:
      return timeState(v > 2 ? '0' + k : k);
    case 1:
      return +(d + k) > 23 ? timeState(d, true) : timeState(d + k);
    case 2:
      return v > 5 ? timeState(d, true) : timeState(d + k);
    default:
      return timeState(d + k);
  }
}

/** Цифры, с которых начать набор существующего времени: пусто (набираем заново) */
export const timeStart = (): TimeState => timeState('');

// ================= Число =================

/** Набор целого числа: без ведущих нулей, не больше max (лишняя цифра не принимается) */
export function numberKey(s: string, key: string, max = 999999): string {
  const k = keyOf(key);
  if (k === '⌫') return s.slice(0, -1);
  if (!/^\d$/.test(k)) return s;
  const next = (s === '0' ? '' : s) + k;
  return +next > max ? s : next;
}

// ================= Деньги =================

const OPS = '+−×÷';
const isOp = (c: string | undefined) => !!c && OPS.includes(c);
/** целых цифр в одном числе, знаков после запятой */
const INT_MAX = 9;
const FRAC_MAX = 2;

/** Текущее (последнее) число выражения */
const lastNumber = (s: string) => s.split(/[+−×÷]/).pop() ?? '';

/** Сумма выражения: × и ÷ раньше + и −; хвостовой знак не мешает; деление на ноль — 0 */
export function moneyValue(expr: string): number {
  const s = isOp(expr.at(-1)) ? expr.slice(0, -1) : expr;
  if (!s) return 0;
  const nums = s.split(/[+−×÷]/).map((x) => (x === '' || x === ',' ? 0 : parseFloat(x.replace(',', '.'))));
  const ops = s.replace(/[^+−×÷]/g, '').split('');
  // сначала умножение и деление
  const terms: number[] = [nums[0]];
  const signs: string[] = [];
  ops.forEach((op, i) => {
    const b = nums[i + 1];
    if (op === '×') terms[terms.length - 1] *= b;
    else if (op === '÷') terms[terms.length - 1] = b === 0 ? 0 : terms[terms.length - 1] / b;
    else {
      signs.push(op);
      terms.push(b);
    }
  });
  const v = terms.slice(1).reduce((a, b, i) => (signs[i] === '+' ? a + b : a - b), terms[0]);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

/**
 * Набор суммы с действиями: + − × ÷, «000», «,», ⌫. Сумма считается сразу (без «=»).
 * Знак после знака заменяет его; запятая одна на число; после запятой — две цифры.
 */
export function moneyKey(s: string, key: string): { expr: string; value: number } {
  const k = keyOf(key);
  const num = lastNumber(s);
  const [int, frac] = num.split(',');
  let e = s;
  if (k === '⌫') e = s.slice(0, -1);
  else if (isOp(k)) {
    if (!s) e = s;
    else if (isOp(s.at(-1)) || s.at(-1) === ',') e = s.slice(0, -1) + k;
    else e = s + k;
  } else if (k === ',') {
    if (frac === undefined) e = s + (num === '' ? '0,' : ',');
  } else if (k === '000') {
    if (frac === undefined && int !== '' && int !== '0' && int.length + 3 <= INT_MAX) e = s + '000';
  } else if (/^\d$/.test(k)) {
    if (frac !== undefined) {
      if (frac.length < FRAC_MAX) e = s + k;
    } else if (int === '0') e = s.slice(0, -1) + k;
    else if (int.length < INT_MAX) e = s + k;
  }
  return { expr: e, value: moneyValue(e) };
}
