import { addDaysYmd, fromYmd, todayYmd, toYmd } from '../utils/mapTasks';
import type { Priority, RepeatRule } from './model';
import { addMonthsClamped, minutesOf, pad2 } from './model';
import { firstRepeatDay } from './when';
import { lang, type Lang } from '../i18n/index';
import { isMoreCode } from '../i18n/more';
import { moreRules } from './parseMore';

/**
 * Разбор быстрого ввода задачи на русском (как «умный ввод» в TickTick):
 * «Позвонить маме завтра в 18:30 каждую неделю !1 #семья ~Личное напомнить за 15 минут»
 */
export interface ParsedTask {
  title: string;
  date?: string;
  time?: string;
  duration?: number;
  priority?: Priority;
  tags: string[];
  /** название списка после ~ */
  list?: string;
  repeat?: RepeatRule;
  reminder?: number;
  /** крайний срок: «срок 15 января», «сдать отчёт до пятницы» (только с opts.deadline) */
  deadline?: string;
  /** дата не написана, а подставлена (сегодня/завтра по времени) — у выбранного дня приоритет */
  dateImplicit?: boolean;
  /** откуда дата: написана словами или посчитана по времени либо повтору */
  dateFrom?: 'text' | 'time' | 'repeat';
  /** найденные фрагменты [начало, конец) — для подсветки */
  spans: [number, number][];
  /** они же с видом: их слова вырезаны из названия */
  parts: ParsedPart[];
  /** распознано, но выключено (skip): слова остались в названии */
  ignored: ParsedPart[];
}

export type PartKind = 'date' | 'time' | 'repeat' | 'reminder' | 'priority' | 'tag' | 'list' | 'duration' | 'deadline';

/** Место в тексте; text — что там написано (если там уже другое, место не учитывается) */
export interface TextRange {
  start: number;
  end: number;
  text?: string;
}

export interface ParsedPart extends Required<TextRange> {
  kind: PartKind;
  /** всё, что задаёт фрагмент: «с 14 до 16» — время и длительность, «через 2 часа» — дату и время */
  sets: PartKind[];
}

export interface ParseOptions {
  /** язык слов (по умолчанию — язык интерфейса): слова языков из i18n/more.ts понимаются только в своём языке */
  lang?: Lang;
  /** отклонённые фрагменты: это просто слова названия */
  rejected?: TextRange[];
  /** виды, которые не применяются (выбраны вручную) */
  skip?: PartKind[];
  /** время задано не словами (руками, слотом календаря): «на час» действует и без времени в тексте */
  timeKnown?: boolean;
  /** узнавать крайний срок; без этого «до пятницы» — всегда дата */
  deadline?: boolean;
}

type Found = Partial<Pick<ParsedTask, 'date' | 'time' | 'duration' | 'priority' | 'list' | 'repeat' | 'reminder' | 'deadline'>> & { tag?: string };

/** Закрытое место в тексте: ни одно правило его не узнаёт */
const MASK = '\uE000';

const B = '(?<=^|[\\s,.;:()])';
/** после «в N» без минут: время, только если дальше конец текста или дата/метка */
/** после числа идёт единица измерения — это не дата */
const UNIT_NEXT = /^(час|мин|сек|л(?![а-яё])|литр|мл|кг|г(?![а-яё])|гр|грам|м(?![а-яё])|км|см|мм|%|раз|шт|руб|₽|\$|тыс|недел|дн|лет|год|месяц|подход|повтор|круг|стакан|страниц|глав|человек|чел(?![а-яё]))/i;
const BARE_HOUR_NEXT = /^($|[#!~^,.]|сегодня|завтра|послезавтра|кажд|ежедн|еженед|по |в |во |на |напомн|через|\d{1,2}[./]\d|\d{1,2}\s+[а-яё]{3})/i;
const E = '(?=$|[\\s,.;:!?()])';

const MONTHS: [RegExp, number][] = [
  [/^янв/, 0],
  [/^фев/, 1],
  [/^мар/, 2],
  [/^апр/, 3],
  [/^ма[йя]/, 4],
  [/^июн/, 5],
  [/^июл/, 6],
  [/^авг/, 7],
  [/^сен/, 8],
  [/^окт/, 9],
  [/^ноя/, 10],
  [/^дек/, 11],
];
const MONTH_RE = '(январ[ья]|янв|феврал[ья]|фев|марта?|мар|апрел[ья]|апр|мая|май|июн[ья]|июн|июл[ья]|июл|августа?|авг|сентябр[ья]|сен|сент|октябр[ья]|окт|ноябр[ья]|ноя|декабр[ья]|дек)';

const WD: [RegExp, number][] = [
  [/^понедельник|^пн/, 1],
  [/^вторник|^вт/, 2],
  [/^сред|^ср/, 3],
  [/^четверг|^чт/, 4],
  [/^пятниц|^пт/, 5],
  [/^суббот|^сб/, 6],
  [/^воскресень|^вс/, 0],
];
const WD_RE = '(понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям|понедельник|вторник|среду|среда|четверг|пятницу|пятница|субботу|суббота|воскресенье|пн|вт|ср|чт|пт|сб|вс)';
/** перед «в N» уже стоит дата («завтра в 8 бег») — голый час тоже время */
const DATE_BEFORE = new RegExp(`(?:^|[\\s,])(сегодня|завтра|послезавтра|${WD_RE}|\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?|\\d{1,2}\\s+${MONTH_RE}\\.?)\\s*$`, 'i');
const U_MIN = 'минуту|минуты|минут|мин';
const U_HOUR = 'часов|часа|час|ч';
const U_DAY = 'день|дня|дней';
const U_WEEK = 'неделю|недели|недель|нед';
const U_MONTH = 'месяцев|месяца|месяц|мес';
const U_YEAR = 'года|год|лет';

function wdOf(s: string): number {
  for (const [re, n] of WD) if (re.test(s)) return n;
  return 1;
}
function monthOf(s: string): number {
  for (const [re, n] of MONTHS) if (re.test(s)) return n;
  return 0;
}

/** Дни недели по-английски и по-казахски (с «-да/-де»: «жұмада» — «в пятницу») */
const WD_EN = '(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun)';
const WD_EN_N: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WD_KK = '(дүйсенбіде|дүйсенбі|сейсенбіде|сейсенбі|сәрсенбіде|сәрсенбі|бейсенбіде|бейсенбі|жұмада|жұма|жм|сенбіде|сенбі|жексенбіде|жексенбі)';
const WD_KK_N: [string, number][] = [['дүй', 1], ['сей', 2], ['сәр', 3], ['бей', 4], ['жұ', 5], ['жм', 5], ['сен', 6], ['жек', 0]];
const wdKk = (s: string) => WD_KK_N.find(([p]) => s.toLowerCase().startsWith(p))?.[1] ?? 1;
/** Дни недели по-испански: «el lunes», «los sábados», «vie»; сокращения «mar» нет — это «море» */
const WD_ES = '(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?|lun|mi[eé]|jue|vie|s[aá]b|dom)';
const WD_ES_N: [string, number][] = [['lu', 1], ['ma', 2], ['mi', 3], ['ju', 4], ['vi', 5], ['sa', 6], ['sá', 6], ['do', 0]];
const wdEs = (s: string) => WD_ES_N.find(([p]) => s.toLowerCase().startsWith(p))?.[1] ?? 1;
const MONTH_ES = '(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)';
const MONTH_ES_N: Record<string, number> = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, set: 8, oct: 9, nov: 10, dic: 11 };

/** Длительность словами: «на 1,5 часа», «for 90 minutes», «1,5 сағатқа» */
const DUR_N: Record<string, number> = {
  один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, десять: 10, полтора: 1.5, полторы: 1.5,
  a: 1, an: 1, one: 1, two: 2, three: 3, 'half a': 0.5, 'half an': 0.5,
  бір: 1, екі: 2, үш: 3, жарты: 0.5, 'бір жарым': 1.5,
  un: 1, una: 1, dos: 2, tres: 3, media: 0.5,
};
const DUR_NUM_RU = '(\\d+(?:[.,]\\d+)?|одну|один|две|два|три|четыре|пять|шесть|семь|десять|полтора|полторы)';
/** после «на 2 часа» — время суток или «раньше»: это не длительность */
const DUR_NOT = /^(утра|дня|вечера|ночи|раньше|позже|назад)/i;
/** n часов (или минут) и ещё extra минут; неразумная (0 или больше суток) — false */
function durOf(n: string | undefined, hours: boolean, extra = 0): Found | false {
  const k = (n ?? '').toLowerCase().replace(/\s+/g, ' ');
  const v = !k ? 1 : (DUR_N[k] ?? Number(k.replace(',', '.')));
  const d = Math.round(v * (hours ? 60 : 1)) + extra;
  return Number.isFinite(d) && d > 0 && d <= 1440 ? { duration: d } : false;
}

/** «срок 15 января», «крайний срок — пятница», «deadline Friday», «fecha límite el lunes», «мерзімі ертең» */
const DEADLINE_WORD = new RegExp(`${B}(?:крайн(?:ий|им)\\s+срок(?:ом)?|срок(?:ом)?|дедлайн|deadline|due(?:\\s+(?:by|on))?|мерзімі|fecha\\s+l[ií]mite|vence)\\s*(?:[:—–-]\\s*)?(?=\\S)`, 'i');
/** «Сдать отчёт до 15 января»: само слово остаётся в названии */
const HAND_IN = new RegExp(`${B}(?:сдать|сдаём|сдаем|сдаю|сдача)${E}`, 'i');
/** Слов в дате не больше: «следующей пятницы», «15 января 2027» */
const DEADLINE_WORDS = 4;

const NUM_WORDS: Record<string, number> = { один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, десять: 10, полчаса: 30 };
const numOf = (s: string | undefined) => (s ? (NUM_WORDS[s] ?? Number(s)) || 1 : 1);
const NUM_RE = '(\\d+|один|одну|два|две|три|четыре|пять|шесть|семь|десять)';

/** Ближайший день недели (сегодня не считается, если strictFuture) */
function nextWeekday(today: string, wd: number, strictFuture = false): string {
  const cur = fromYmd(today).getDay();
  let diff = (wd - cur + 7) % 7;
  if (diff === 0 && strictFuture) diff = 7;
  return addDaysYmd(today, diff);
}

export function parseTask(input: string, now = new Date(), opts: ParseOptions = {}): ParsedTask {
  const today = toYmd(now);
  const out: ParsedTask = { title: '', tags: [], spans: [], parts: [], ignored: [] };
  let s = input;

  const blank = (start: number, end: number, ch: string) => {
    s = s.slice(0, start) + ch.repeat(end - start) + s.slice(end);
  };
  for (const r of opts.rejected ?? []) {
    const end = Math.min(r.end, input.length);
    if (r.start < end && (r.text === undefined || input.slice(r.start, r.end) === r.text)) blank(r.start, end, MASK);
  }

  /** Фрагмент выключен. «Через 2 часа» — это момент целиком: выбраны вручную дата или время — он не действует весь */
  const off = (kind: PartKind, sets: PartKind[]) => {
    const moment = sets.includes('date') && sets.includes('time');
    return !!opts.skip?.some((k) => k === kind || (moment && (k === 'date' || k === 'time')));
  };

  /**
   * Найти шаблон, применить и «вырезать» из текста (заменив пробелами, чтобы индексы не съехали).
   * Действует первое значение: слова второго такого же («в 10:00 или в 15:00») остаются в названии.
   */
  const take = (main: PartKind, re: RegExp, fn: (m: RegExpExecArray) => Found | false) => {
    const g = new RegExp(re.source, re.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(s))) {
      const found = fn(m);
      if (!found) continue;
      const { tag, ...values } = found;
      if (Object.keys(values).some((k) => out[k as keyof typeof values] !== undefined)) continue;
      const sets = Object.keys(found) as PartKind[];
      // «каждое 20 число» — прежде всего повтор
      const kind = sets.includes('repeat') ? 'repeat' : main;
      const text = m[0].trim();
      const start = m.index + m[0].indexOf(text);
      const part: ParsedPart = { kind, sets, start, end: start + text.length, text };
      if (off(kind, sets)) {
        out.ignored.push(part);
        blank(part.start, part.end, MASK);
        continue;
      }
      out.parts.push(part);
      blank(m.index, m.index + m[0].length, ' ');
      Object.assign(out, values);
      if (tag && !out.tags.includes(tag)) out.tags.push(tag);
    }
  };

  // ---------- повторы ----------
  const R = (repeat: RepeatRule) => () => ({ repeat });
  // немецкий, китайский, арабский… (parseMore.ts) — до остальных: в их словах встречаются куски чужих
  const code = opts.lang ?? lang;
  const more = isMoreCode(code) ? moreRules(code) : null;
  // «31 числа» в коротком месяце: день правила (см. ниже) — и для чисел на других языках
  let monthDay: { day: number; start: number } | undefined;
  /** ближайшее такое число: 31 числа в ноябре — 30 ноября */
  const nextMonthDay = (day: number) => {
    const t = fromYmd(today);
    const at = (y: number, mo: number) => new Date(y, mo, Math.min(day, new Date(y, mo + 1, 0).getDate()));
    const d = at(t.getFullYear(), t.getMonth());
    return toYmd(toYmd(d) < today ? at(t.getFullYear(), t.getMonth() + 1) : d);
  };
  if (more) {
    take('repeat', more.monthDay, (m) => {
      const day = +(m.groups?.d ?? 0);
      if (day < 1 || day > 31) return false;
      monthDay = { day, start: m.index };
      return { date: nextMonthDay(day), repeat: { freq: 'monthly', interval: 1 } };
    });
    if (more.workdays) take('repeat', more.workdays, R({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }));
    take('repeat', more.every, (m) => ({ repeat: { freq: 'weekly', interval: 1, weekdays: more.wdsIn(m[0]) } }));
    take('repeat', more.daily, R({ freq: 'daily', interval: 1 }));
    // по-индонезийски «setiap Minggu» с большой буквы — воскресенье, «setiap minggu» — неделя
    take('repeat', more.weekly, (m) => ({ repeat: { freq: 'weekly', interval: 1, ...(code === 'id' && m[0].includes('Minggu') ? { weekdays: [0] } : {}) } }));
    take('repeat', more.monthly, R({ freq: 'monthly', interval: 1 }));
    take('repeat', more.yearly, R({ freq: 'yearly', interval: 1 }));
    take('date', more.inDays, (m) => ({ date: addDaysYmd(today, +m.groups!.n) }));
    take('date', more.inWeeks, (m) => ({ date: addDaysYmd(today, 7 * +(m.groups?.n ?? 1)) }));
    take('date', more.date, (m) => {
      const g = m.groups ?? {};
      const no = g.mo ?? g.mo2;
      const mon = no ? +no - 1 : more.monthOf(g.mon ?? '');
      const day = +(g.d ?? g.d2);
      const y = g.y ?? g.y2;
      const year = y ? +y : fromYmd(today).getFullYear();
      let d = new Date(year, mon, day);
      if (mon < 0 || d.getMonth() !== mon) return false;
      if (!y && toYmd(d) < today) d = new Date(year + 1, mon, day);
      return { date: toYmd(d) };
    });
    take('date', more.after, () => ({ date: addDaysYmd(today, 2) }));
    take('date', more.tomorrow, () => ({ date: addDaysYmd(today, 1) }));
    take('date', more.today, () => ({ date: today }));
    take('date', more.on, (m) => {
      const wd = Math.max(0, more.wdIn(m[0]));
      // «下周三», «来週の水曜日» — день следующей недели (она начинается с понедельника)
      if (more.nextWeek?.test(m[0])) return { date: addDaysYmd(today, 7 - ((fromYmd(today).getDay() + 6) % 7) + ((wd + 6) % 7)) };
      return { date: nextWeekday(today, wd) };
    });
    const at = (g: Record<string, string | undefined>, e: '' | 'e') => {
      const h = +(g[`${e}h`] ?? g[`${e}h2`] ?? NaN);
      const mi = g[`${e}half`] ? 30 : +(g[`${e}m`] ?? g[`${e}m2`] ?? 0);
      return h > 23 || mi > 59 ? NaN : h * 60 + mi;
    };
    if (more.range)
      take('time', more.range, (m) => {
        const g = m.groups ?? {};
        let a = at(g, '');
        let b = at(g, 'e');
        if (Number.isNaN(a) || Number.isNaN(b)) return false;
        if (g.pm && a < 720) {
          a += 720;
          if (b < 720) b += 720;
        }
        if (b <= a) b += 1440;
        return { time: `${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`, duration: b - a };
      });
    const num = (m: RegExpExecArray, hours: boolean) => {
      const g = m.groups ?? {};
      return durOf(g.one ? '1' : g.n, hours, g.plus ? 30 : 0);
    };
    if (more.half) take('duration', more.half, () => ({ duration: 30 }));
    take('duration', more.hours, (m) => num(m, true));
    take('duration', more.minutes, (m) => num(m, false));
    for (const re of more.time)
      take('time', re, (m) => {
        const g = m.groups ?? {};
        // «halb 9» — 8:30; тайское «2 ทุ่ม» — 20:00
        let h = g.hb ? (+g.hb || 24) - 1 : g.tum ? 18 + +g.tum : +g.h;
        const mi = g.half || g.hb ? 30 : +(g.m ?? g.m2 ?? 0);
        if (h > 23 || mi > 59) return false;
        // голый час («um 9») — только в конце, перед меткой или когда день уже назван
        const rest = s.slice(m.index + m[0].length).trimStart();
        const bare = /\d\s*$/.test(m[0]) && !g.hb && g.m === undefined && g.m2 === undefined;
        if (bare && !out.date && !out.repeat && !/^($|[#!~^,.])/.test(rest)) return false;
        if ((g.pm || g.pm2 || g.pm3) && h < 12) h += 12;
        if ((g.am || g.am2 || g.am3) && h === 12) h = 0;
        return { time: `${pad2(h)}:${pad2(mi)}` };
      });
  }
  take('repeat', new RegExp(`${B}(ежедневно|каждый день)${E}`, 'i'), R({ freq: 'daily', interval: 1 }));
  take('repeat', new RegExp(`${B}по будням${E}`, 'i'), R({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }));
  take('repeat', new RegExp(`${B}по выходным${E}`, 'i'), R({ freq: 'weekly', interval: 1, weekdays: [0, 6] }));
  take('repeat', new RegExp(`${B}(еженедельно|каждую неделю)${E}`, 'i'), R({ freq: 'weekly', interval: 1 }));
  take('repeat', new RegExp(`${B}(ежемесячно|каждый месяц)${E}`, 'i'), R({ freq: 'monthly', interval: 1 }));
  take('repeat', new RegExp(`${B}(ежегодно|каждый год)${E}`, 'i'), R({ freq: 'yearly', interval: 1 }));
  take('repeat', new RegExp(`${B}кажд(?:ые|ый|ую|ое)\\s+${NUM_RE}\\s+(${U_DAY}|${U_WEEK}|${U_MONTH}|${U_YEAR})${E}`, 'i'), (m) => {
    const n = numOf(m[1].toLowerCase());
    const u = m[2].toLowerCase();
    return { repeat: { freq: u.startsWith('д') ? 'daily' : u.startsWith('н') ? 'weekly' : u.startsWith('м') ? 'monthly' : 'yearly', interval: n } };
  });
  take('repeat', new RegExp(`${B}(?:кажд(?:ый|ую|ое)|по)\\s+${WD_RE}(?:(?:\\s*,\\s*|\\s+и\\s+)${WD_RE})*${E}`, 'i'), (m) => {
    const days = [...m[0].toLowerCase().matchAll(new RegExp(WD_RE, 'gi'))].map((x) => wdOf(x[1].toLowerCase()));
    return { repeat: { freq: 'weekly', interval: 1, weekdays: [...new Set(days)] } };
  });

  // по-казахски: «күн сайын», «апта сайын», «әр жұма»; по-английски — только «every friday» («every day is a gift» — не повтор)
  take('repeat', new RegExp(`${B}(күн|апта|ай|жыл)\\s+сайын${E}`, 'i'), (m) => {
    const u = m[1].toLowerCase();
    return { repeat: { freq: u === 'күн' ? 'daily' : u === 'апта' ? 'weekly' : u === 'ай' ? 'monthly' : 'yearly', interval: 1 } };
  });
  take('repeat', new RegExp(`${B}әр\\s+${WD_KK}${E}`, 'i'), (m) => ({ repeat: { freq: 'weekly', interval: 1, weekdays: [wdKk(m[1])] } }));
  take('repeat', new RegExp(`${B}every\\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)${E}`, 'i'), (m) => ({
    repeat: { freq: 'weekly', interval: 1, weekdays: [WD_EN_N[m[1].slice(0, 3).toLowerCase()]] },
  }));
  // по-испански: «cada día», «todos los días», «de lunes a viernes», «cada semana», «todos los lunes»
  take('repeat', new RegExp(`${B}(?:diariamente|cada\\s+d[ií]a|todos\\s+los\\s+d[ií]as)${E}`, 'i'), R({ freq: 'daily', interval: 1 }));
  take('repeat', new RegExp(`${B}de\\s+lunes\\s+a\\s+viernes${E}`, 'i'), R({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }));
  take('repeat', new RegExp(`${B}(?:semanalmente|cada\\s+semana|todas\\s+las\\s+semanas)${E}`, 'i'), R({ freq: 'weekly', interval: 1 }));
  take('repeat', new RegExp(`${B}(?:mensualmente|cada\\s+mes|todos\\s+los\\s+meses)${E}`, 'i'), R({ freq: 'monthly', interval: 1 }));
  take('repeat', new RegExp(`${B}(?:anualmente|cada\\s+a[ñn]o|todos\\s+los\\s+a[ñn]os)${E}`, 'i'), R({ freq: 'yearly', interval: 1 }));
  take('repeat', new RegExp(`${B}(?:cada|todos\\s+los)\\s+${WD_ES}${E}`, 'i'), (m) => ({ repeat: { freq: 'weekly', interval: 1, weekdays: [wdEs(m[1])] } }));

  // ---------- крайний срок: до дат, иначе «до 15 января» стало бы днём задачи; у повторов его нет ----------
  if (opts.deadline && !out.repeat) {
    /** дата вплотную с места at: её день и конец */
    const dateAt = (at: number): { date: string; end: number } | null => {
      const words = [...s.slice(at).matchAll(/\S+/g)].slice(0, DEADLINE_WORDS);
      for (let n = words.length; n > 0; n--) {
        const w = words[n - 1];
        const rest = s.slice(at, at + w.index + w[0].length);
        const p = parseTask(rest, now, { lang: opts.lang });
        const hit = p.parts.find((x) => x.kind === 'date' && x.sets.length === 1);
        if (p.date && hit && !rest.slice(0, hit.start).trim()) return { date: p.date, end: at + hit.end };
      }
      return null;
    };
    const mark = (start: number, found: { date: string; end: number }) => {
      const part: ParsedPart = { kind: 'deadline', sets: ['deadline'], start, end: found.end, text: input.slice(start, found.end) };
      if (off('deadline', part.sets)) {
        out.ignored.push(part);
        return blank(start, part.end, MASK);
      }
      out.parts.push(part);
      out.deadline = found.date;
      blank(start, part.end, ' ');
    };
    const w = DEADLINE_WORD.exec(s);
    const said = w && dateAt(w.index + w[0].length);
    if (w && said) mark(w.index, said);
    else if (HAND_IN.test(s)) {
      const g = new RegExp(`${B}до\\s`, 'gi');
      for (let m = g.exec(s); m; m = g.exec(s)) {
        const at = dateAt(m.index);
        if (!at) continue;
        mark(m.index, at);
        break;
      }
    }
  }

  // ---------- «20 числа», «к 5-му числу», «каждое 20 число» ----------
  // до разбора времени: иначе «к 20 числу» при повторе стало бы временем 20:00
  take('date',new RegExp(`${B}(кажд(?:ое|ого)\\s+)?(?:(?:до|к|ко|на)\\s+)?(\\d{1,2})(?:-?(?:го|е|ое|му))?\\s+(?:числа|число|числу)${E}`, 'i'), (m) => {
    const day = +m[2];
    if (day < 1 || day > 31) return false;
    monthDay = { day, start: m.index };
    return { date: nextMonthDay(day), ...(m[1] && !out.repeat ? { repeat: { freq: 'monthly' as const, interval: 1 } } : {}) };
  });

  // ---------- «до конца месяца» — окончание повтора, только если повтор есть в словах (день — когда известна дата) ----------
  let toMonthEnd = false;
  const endRe = new RegExp(
    `${B}(?:до\\s+конца\\s+(?:этого\\s+)?месяца|(?:until|till)\\s+(?:the\\s+)?end\\s+of\\s+(?:the\\s+|this\\s+)?month|(?:осы\\s+)?ай\\s+соңына\\s+дейін)${E}`,
    'i',
  );
  const em = out.repeat ? endRe.exec(s) : null;
  if (em) {
    const text = em[0].trim();
    const start = em.index + em[0].indexOf(text);
    const part: ParsedPart = { kind: 'repeat', sets: ['repeat'], start, end: start + text.length, text };
    if (off('repeat', part.sets)) {
      out.ignored.push(part);
      blank(start, part.end, MASK);
    } else {
      out.parts.push(part);
      blank(start, part.end, ' ');
      toMonthEnd = true;
    }
  }

  // ---------- напоминание ----------
  take('reminder', new RegExp(`${B}напомни(?:ть)?\\s+за\\s+${NUM_RE}?\\s*(полчаса|${U_MIN}|${U_HOUR}|${U_DAY}|${U_WEEK})${E}`, 'i'), (m) => {
    const n = numOf(m[1]?.toLowerCase());
    const u = m[2].toLowerCase();
    return { reminder: -(u === 'полчаса' ? 30 : u.startsWith('м') ? n : u.startsWith('ч') ? n * 60 : u.startsWith('н') ? n * 10080 : n * 1440) };
  });

  // ---------- интервал времени «с 14 до 16», «14:00-15:30» ----------
  const T = '(\\d{1,2})(?:[:.](\\d{2}))?';
  take('time', new RegExp(`${B}(?:с\\s+)?${T}\\s*(?:-|–|—|до)\\s*${T}${E}`, 'i'), (m) => {
    if (!/[:.]/.test(m[0]) && !/^с\s/i.test(m[0])) return false;
    const h1 = +m[1], m1 = +(m[2] ?? 0), h2 = +m[3], m2 = +(m[4] ?? 0);
    if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return false;
    const a = h1 * 60 + m1;
    let b = h2 * 60 + m2;
    if (b <= a) b += 1440;
    return { time: `${pad2(h1)}:${pad2(m1)}`, duration: b - a };
  });

  // ---------- время ----------
  if (!out.time) {
    take('time', new RegExp(`${B}(?:в|к)\\s+${T}(\\s*час(?:а|ов|ам)?)?(?:\\s*(утра|дня|вечера|ночи))?${E}`, 'i'), (m) => {
      let h = +m[1];
      const mi = +(m[2] ?? 0);
      const hourWord = !!m[3];
      const part = m[4]?.toLowerCase();
      if (part === 'дня' || part === 'вечера') h = h < 12 ? h + 12 : h;
      // «в 12 ночи» — 00:00, «в 11 ночи» — 23:00, «в 2 ночи» — 02:00
      if (part === 'ночи') h = h === 12 ? 0 : h >= 6 ? h + 12 : h;
      if (h > 23 || mi > 59) return false;
      // «в 3 раза» — не время: голый час принимаем только в конце или перед датой/меткой
      // …или рядом уже есть повтор/дата: «каждый день в 8 бег», «завтра в 8 бег»
      const rest = s.slice(m.index + m[0].length).trimStart();
      const ctx = (!!out.repeat || DATE_BEFORE.test(s.slice(0, m.index))) && !UNIT_NEXT.test(rest);
      if (!m[2] && !part && !hourWord && !ctx && !BARE_HOUR_NEXT.test(rest)) return false;
      // «встреча в 3» — скорее днём, чем в 3 ночи
      if (!m[2] && !part && h >= 1 && h <= 5) h += 12;
      return { time: `${pad2(h)}:${pad2(mi)}` };
    });
  }
  if (!out.time) {
    // «a las 18:30», «a las 6 de la tarde», «a la 1», «a las 9 h»
    take('time', new RegExp(`${B}a\\s+las?\\s+${T}(?:\\s*(?:h|hs|hrs)\\.?)?(?:\\s+(?:de|en|por)\\s+la\\s+(ma[ñn]ana|tarde|noche|madrugada))?${E}`, 'i'), (m) => {
      let h = +m[1];
      const mi = +(m[2] ?? 0);
      const part = m[3]?.toLowerCase();
      if (h > 23 || mi > 59) return false;
      if (part === 'tarde' && h < 12) h += 12;
      // «a las 12 de la noche» — 00:00, «a las 10 de la noche» — 22:00, «a las 2 de la noche» — 02:00
      if (part === 'noche') h = h === 12 ? 0 : h >= 6 && h < 12 ? h + 12 : h;
      // «a las 3» — скорее днём, чем ночью (как «в 3»)
      if (!m[2] && !part && h >= 1 && h <= 5) h += 12;
      return { time: `${pad2(h)}:${pad2(mi)}` };
    });
  }
  if (!out.time) {
    // «at 18:30», «сағат 18:30» — слово уходит вместе со временем
    take('time', new RegExp(`${B}(?:(?:at|сағат)\\s+)?(\\d{1,2})[:](\\d{2})${E}`, 'i'), (m) => {
      if (+m[1] > 23 || +m[2] > 59) return false;
      return { time: `${pad2(+m[1])}:${m[2]}` };
    });
  }
  if (!out.time) {
    take('time', new RegExp(`${B}(утром|с утра|днём|днем|в обед|вечером|ночью|в полдень|в полночь)${E}`, 'i'), (m) => {
      const w = m[1].toLowerCase();
      const time = w.includes('утр') ? '09:00' : w.includes('полдень') ? '12:00' : w.includes('обед') ? '13:00' : w.startsWith('дн') ? '14:00' : w.startsWith('веч') ? '19:00' : w.includes('полночь') ? '00:00' : '22:00';
      return { time };
    });
  }
  if (!out.time) {
    // «por la mañana» — утро 9:00 (а не «завтра»), «en la tarde» — 15:00, «por la noche» — 20:00, «al mediodía», «a medianoche»
    const esPart = (w: string) => (w.startsWith('ma') ? '09:00' : w === 'tarde' ? '15:00' : '20:00');
    take('time', new RegExp(`${B}(?:(?:por|en|de)\\s+la\\s+(ma[ñn]ana|tarde|noche)|al?\\s+mediod[ií]a|a\\s+(?:la\\s+)?medianoche)${E}`, 'i'), (m) => {
      const w = m[0].toLowerCase();
      return { time: w.includes('medianoche') ? '00:00' : w.includes('mediod') ? '12:00' : esPart(m[1].toLowerCase()) };
    });
    // «esta tarde», «esta noche» — сегодня в это время
    take('time', new RegExp(`${B}esta\\s+(ma[ñn]ana|tarde|noche)${E}`, 'i'), (m) => ({ date: today, time: esPart(m[1].toLowerCase()) }));
  }

  // ---------- длительность: «на 1,5 часа», «на полтора часа», «на 90 минут», «на час», «for an hour», «1,5 сағатқа» ----------
  take('duration', new RegExp(`${B}на\\s+(?:${DUR_NUM_RU}\\s*)?(полчаса|часов|часа|час|ч|минуты|минуту|минут|мин)(?:\\s+(\\d{1,2})\\s*(?:минуты|минуту|минут|мин))?${E}`, 'i'), (m) => {
    if (DUR_NOT.test(s.slice(m.index + m[0].length).trimStart())) return false;
    const u = m[2].toLowerCase();
    // без числа — только «на час», «на полчаса», «на минуту»
    if (!m[1] && !['час', 'полчаса', 'минуту'].includes(u)) return false;
    if (u === 'полчаса') return m[1] ? false : { duration: 30 };
    return durOf(m[1], u.startsWith('ч'), m[3] ? +m[3] : 0);
  });
  take('duration', new RegExp(`${B}for\\s+(\\d+(?:[.,]\\d+)?|an?|one|two|three|half\\s+an?)\\s*(hours?|hrs?|h|minutes?|mins?|min)(\\s+and\\s+a\\s+half)?(?:\\s+(?:and\\s+)?(\\d{1,2})\\s*(?:minutes?|mins?|min))?${E}`, 'i'), (m) => {
    const hours = m[2].toLowerCase().startsWith('h');
    const d = durOf(m[1], hours, m[4] ? +m[4] : 0);
    if (!d || !m[3]) return d;
    // «for an hour and a half»
    return hours ? { duration: d.duration! + 30 } : false;
  });
  // «por 1,5 horas», «durante 90 minutos», «por una hora y media», «por media hora»
  take('duration', new RegExp(`${B}(?:por|durante)\\s+(\\d+(?:[.,]\\d+)?|una?|dos|tres|media)\\s*(horas?|hrs?|h|minutos?|mins?|min)(\\s+y\\s+media)?(?:\\s+y\\s+(\\d{1,2})\\s*(?:minutos?|mins?|min))?${E}`, 'i'), (m) => {
    const hours = m[2].toLowerCase().startsWith('h');
    const d = durOf(m[1], hours, m[4] ? +m[4] : 0);
    if (!d || !m[3]) return d;
    return hours ? { duration: d.duration! + 30 } : false;
  });
  take('duration', new RegExp(`${B}(\\d+(?:[.,]\\d+)?|бір\\s+жарым|бір|екі|үш|жарты)\\s*(?:сағат\\s+(\\d{1,2})\\s*минутқа|(сағатқа|минутқа))${E}`, 'i'), (m) =>
    m[2] ? durOf(m[1], true, +m[2]) : durOf(m[1], m[3].toLowerCase().startsWith('с')),
  );

  // ---------- дата ----------
  const D = (date: string) => () => ({ date });
  // «на завтра купить хлеб» — предлог уходит вместе с датой, а не остаётся в названии
  take('date', new RegExp(`${B}(?:на\\s+)?послезавтра${E}`, 'i'), D(addDaysYmd(today, 2)));
  take('date', new RegExp(`${B}(?:на\\s+)?завтра${E}`, 'i'), D(addDaysYmd(today, 1)));
  take('date', new RegExp(`${B}(?:на\\s+)?сегодня${E}`, 'i'), D(today));
  // английский и казахский — только эти три дня: иначе «tomorrow 18:00» встало бы на сегодня, а слово осталось в названии
  take('date', new RegExp(`${B}(?:(?:the\\s+)?day\\s+after\\s+tomorrow|бүрсігүні)${E}`, 'i'), D(addDaysYmd(today, 2)));
  take('date', new RegExp(`${B}(?:tomorrow|ертең)${E}`, 'i'), D(addDaysYmd(today, 1)));
  take('date', new RegExp(`${B}(?:today|бүгін)${E}`, 'i'), D(today));
  // по-испански — тоже три дня, с «para»; «por la mañana» и «esta mañana» — утро, а не завтра
  take('date', new RegExp(`${B}(?:para\\s+)?pasado\\s+ma[ñn]ana${E}`, 'i'), D(addDaysYmd(today, 2)));
  take('date', new RegExp(`${B}(?:para\\s+)?(?<!(?:la|esta)\\s+)ma[ñn]ana${E}`, 'i'), D(addDaysYmd(today, 1)));
  take('date', new RegExp(`${B}(?:para\\s+)?hoy${E}`, 'i'), D(today));
  take('date', new RegExp(`${B}через\\s+${NUM_RE}?\\s*(полчаса|${U_MIN}|${U_HOUR}|${U_DAY}|${U_WEEK}|${U_MONTH}|${U_YEAR})${E}`, 'i'), (m) => {
    const n = numOf(m[1]?.toLowerCase());
    const u = m[2].toLowerCase();
    if (u.startsWith('мин') || u.startsWith('ч') || u === 'полчаса') {
      const add = u === 'полчаса' ? 30 : u.startsWith('мин') ? n : n * 60;
      const t = new Date(now.getTime() + add * 60000);
      return { date: toYmd(t), time: `${pad2(t.getHours())}:${pad2(t.getMinutes())}` };
    }
    if (u.startsWith('д')) return { date: addDaysYmd(today, n) };
    if (u.startsWith('н')) return { date: addDaysYmd(today, 7 * n) };
    // 31 января + месяц — 28 февраля, а не 3 марта
    return { date: addMonthsClamped(today, u.startsWith('м') ? n : 12 * n) };
  });
  take('date', new RegExp(`${B}на следующей неделе${E}`, 'i'), D(nextWeekday(today, 1, true)));
  take('date', new RegExp(`${B}на (?:этих )?выходных${E}`, 'i'), D(nextWeekday(today, 6)));
  take('date', new RegExp(`${B}(?:в|во|на)?\\s*(следующ(?:ий|ую|ее))?\\s*${WD_RE}${E}`, 'i'), (m) => {
    // без предлога («окружающая среда») — не дата; короткое «пт» — дата и без него (кроме «100 вт» — это ватты)
    const short = /^(пн|вт|ср|чт|пт|сб|вс)$/i.test(m[2]) && !/\d\s*$/.test(s.slice(0, m.index));
    if (!/^(в|во|на)\s/i.test(m[0].trim()) && !m[1] && !short) return false;
    const wd = wdOf(m[2].toLowerCase());
    const date = nextWeekday(today, wd, !!m[1]);
    return { date: m[1] && daysBetweenSimple(today, date) < 7 ? addDaysYmd(date, 7) : date };
  });
  // «до пятницы», «к пятнице» — срок в этот день
  take('date', new RegExp(`${B}(?:до|к|ко)\\s+(понедельника|вторника|среды|четверга|пятницы|субботы|воскресенья|понедельнику|вторнику|среде|четвергу|пятнице|субботе|воскресенью)${E}`, 'i'), (m) => {
    return { date: nextWeekday(today, wdOf(m[1].toLowerCase())) };
  });
  // «friday», «on fri», «next monday»; короткие sat/sun/wed — обычные слова: только с «on»/«next»
  take('date', new RegExp(`${B}(on\\s+)?(next\\s+)?${WD_EN}${E}`, 'i'), (m) => {
    const w = m[3].toLowerCase();
    if (!m[1] && !m[2] && /^(sat|sun|wed)$/.test(w)) return false;
    const date = nextWeekday(today, WD_EN_N[w.slice(0, 3)], !!m[2]);
    return { date: m[2] && daysBetweenSimple(today, date) < 7 ? addDaysYmd(date, 7) : date };
  });
  // «жұма», «жұмада», «келесі дүйсенбі»
  take('date', new RegExp(`${B}(келесі\\s+)?${WD_KK}${E}`, 'i'), (m) => {
    const date = nextWeekday(today, wdKk(m[2]), !!m[1]);
    return { date: m[1] && daysBetweenSimple(today, date) < 7 ? addDaysYmd(date, 7) : date };
  });
  // «el viernes», «para el lunes», «el próximo lunes», «el lunes que viene», «vie» — ближайший такой день;
  // «los lunes» без «todos» — не дата
  take('date', new RegExp(`${B}(?:(?:para\\s+)?el\\s+)?(?:(pr[oó]ximo)\\s+)?(?<!los\\s+)${WD_ES}(\\s+(?:que\\s+viene|pr[oó]ximo))?${E}`, 'i'), (m) => ({
    date: nextWeekday(today, wdEs(m[2]), !!(m[1] || m[3])),
  }));
  // «25 de diciembre», «el 3 de enero de 2027»
  take('date', new RegExp(`${B}(?:(?:para\\s+)?el\\s+)?(\\d{1,2})\\s+de\\s+${MONTH_ES}(?:\\s+(?:de\\s+)?(\\d{4}))?${E}`, 'i'), (m) => {
    const day = +m[1];
    const mon = MONTH_ES_N[m[2].toLowerCase().slice(0, 3)];
    let year = m[3] ? +m[3] : fromYmd(today).getFullYear();
    let d = new Date(year, mon, day);
    if (d.getMonth() !== mon) return false;
    if (!m[3] && toYmd(d) < today) d = new Date(++year, mon, day);
    return { date: toYmd(d) };
  });
  take('date', new RegExp(`${B}(?:(?:до|к|на)\\s+)?(\\d{1,2})\\s+${MONTH_RE}\\.?(?:\\s+(\\d{4}))?${E}`, 'i'), (m) => {
    const day = +m[1];
    const mon = monthOf(m[2].toLowerCase());
    let year = m[3] ? +m[3] : fromYmd(today).getFullYear();
    let d = new Date(year, mon, day);
    if (d.getMonth() !== mon) return false;
    if (!m[3] && toYmd(d) < today) d = new Date(++year, mon, day);
    return { date: toYmd(d) };
  });
  take('date', new RegExp(`${B}(?:(?:до|к|на)\\s+)?(\\d{1,2})[./](\\d{2})(?:[./](\\d{2,4}))?${E}`, 'i'), (m) => {
    if (UNIT_NEXT.test(s.slice(m.index + m[0].length).trimStart())) return false;
    const day = +m[1];
    const mon = +m[2] - 1;
    if (mon < 0 || mon > 11 || day < 1 || day > 31) return false;
    let year = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : fromYmd(today).getFullYear();
    let d = new Date(year, mon, day);
    if (d.getMonth() !== mon) return false;
    if (!m[3] && toYmd(d) < today) d = new Date(++year, mon, day);
    return { date: toYmd(d) };
  });

  // ---------- приоритет ----------
  take('priority', /(?<=^|\s)!(1|2|3|высокий|высок|средний|сред|низкий|низк|!!|!)(?=$|\s)/i, (m) => {
    const v = m[1].toLowerCase();
    return { priority: (v === '1' || v.startsWith('выс') || v === '!!' ? 1 : v === '2' || v.startsWith('сред') || v === '!' ? 2 : 3) as Priority };
  });

  // ---------- теги и список ----------
  take('tag', /(?<=^|\s)#([\p{L}\p{M}\p{N}_\-/]+)/u, (m) => ({ tag: m[1] }));
  take('list', /(?<=^|\s)[~^]([\p{L}\p{M}\p{N}_-]+)/u, (m) => ({ list: m[1] }));

  // «каждое 31 число» в ноябре встало на 30-е — а дальше повтор всё равно 31-го (в коротком месяце — последний день)
  const md = monthDay;
  const r = out.repeat;
  if (md && r?.freq === 'monthly' && !r.day && !r.monthWeek && !r.lastDay && out.date && fromYmd(out.date).getDate() !== md.day && out.parts.some((p) => p.start === md.start)) {
    out.repeat = { ...r, day: md.day };
  }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const passedToday = !!out.time && minutesOf(out.time) <= nowMin;
  if (out.date) out.dateFrom = 'text';
  // повтор без даты — первый подходящий день (сегодняшний, только если время ещё не прошло):
  // «каждую неделю в 9», сказанное в 12:00, — через неделю, а не сразу просроченная задача
  else if (out.repeat) {
    out.date = firstRepeatDay(out.repeat, today, passedToday);
    out.dateFrom = 'repeat';
  }
  // время без даты — сегодня (или завтра, если время уже прошло); вызывающий может подставить выбранный день
  if (out.time && !out.date) {
    out.date = passedToday ? addDaysYmd(today, 1) : today;
    out.dateImplicit = true;
    out.dateFrom = 'time';
  }

  // «до конца месяца»: последний день месяца, в котором начинается повтор
  if (toMonthEnd && out.repeat) {
    const base = fromYmd(out.date && out.date > today ? out.date : today);
    out.repeat = { ...out.repeat, until: toYmd(new Date(base.getFullYear(), base.getMonth() + 1, 0)) };
  }
  // длительность без времени не сохранить: «на час» остаётся словами названия (если время не задано иначе)
  if (out.duration !== undefined && !out.time && !opts.timeKnown) {
    for (const p of out.parts.filter((x) => x.kind === 'duration')) {
      blank(p.start, p.end, MASK);
      out.ignored.push(p);
    }
    out.parts = out.parts.filter((x) => x.kind !== 'duration');
    delete out.duration;
  }

  // закрытые места — просто слова названия
  const words = Array.from({ length: input.length }, (_, i) => (s[i] === MASK ? input[i] : s[i])).join('');
  out.title = words.replace(/\s+/g, ' ').trim() || input.trim();
  const byPlace = (a: ParsedPart, b: ParsedPart) => a.start - b.start;
  out.parts.sort(byPlace);
  out.ignored.sort(byPlace);
  out.spans = out.parts.map((p) => [p.start, p.end]);
  return out;
}

function daysBetweenSimple(a: string, b: string) {
  return Math.round((fromYmd(b).getTime() - fromYmd(a).getTime()) / 86400000);
}

export { todayYmd };
