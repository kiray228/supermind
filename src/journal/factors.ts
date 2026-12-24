/**
 * Что влияет на настроение. Чистые функции: метки дня («работа», «сон», своя) и связь меток и привычек с настроением.
 *
 * Метки — PlannerDay.factors: готовые кодом ('f:sport' — переводится), свои текстом. Пустой список — сняли все
 * (при слиянии с другим устройством снятое не возвращается).
 *
 * Вывод показываем, только когда данных хватает: не меньше пяти дней с меткой и пяти без неё, а разница заметно
 * больше обычного разброса настроения. Мало данных — говорим, сколько дней осталось; связи не видно — так и пишем.
 */
import type { Habit, PlannerData, PlannerDay } from '../types';
import { t } from '../i18n/index';
import { doneOn, frozenOn, isActiveHabit, isDueOn, isQuit } from '../habits/model';
import { moodScore } from '../review/weekly';
import { addDaysYmd } from '../utils/mapTasks';

type Days = PlannerData['days'];

export interface Factor {
  id: string;
  icon: string;
  name: string;
}

export const FACTORS: Factor[] = [
  { id: 'f:work', icon: '💼', name: t('Работа') },
  { id: 'f:family', icon: '🏠', name: t('Семья') },
  { id: 'f:friends', icon: '👋', name: t('Друзья') },
  { id: 'f:sleep', icon: '😴', name: t('Сон') },
  { id: 'f:sport', icon: '🏃', name: t('Спорт@@factor') },
  { id: 'f:health', icon: '❤️', name: t('Здоровье') },
  { id: 'f:money', icon: '💰', name: t('Деньги') },
  { id: 'f:rest', icon: '🌴', name: t('Отдых') },
];

const BY_ID = new Map(FACTORS.map((f) => [f.id, f]));
export const OWN_MAX = 24;

/** Метка для показа. Код из более новой версии приложения — null: не показываем, но и не теряем */
export function factorOf(id: string): Factor | null {
  return BY_ID.get(id) ?? (id.startsWith('f:') ? null : { id, icon: '', name: id });
}

export const factorsOf = (day: PlannerDay | undefined): string[] => (Array.isArray(day?.factors) ? day.factors.filter((x) => typeof x === 'string') : []);

/** Своя метка: без лишних пробелов; совпала с готовой по названию — готовая */
export function ownFactor(raw: string): string | null {
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, OWN_MAX).trim();
  if (!s || s.startsWith('f:')) return null;
  return FACTORS.find((f) => f.name.toLowerCase() === s.toLowerCase())?.id ?? s;
}

/** Включить / выключить метку дня */
export function withFactor(day: PlannerDay, id: string, on = !factorsOf(day).includes(id)): PlannerDay {
  const rest = factorsOf(day).filter((x) => x !== id);
  return { ...day, factors: on ? [...rest, id] : rest };
}

/** Свои метки, которыми пользуются: чаще — раньше; отмеченные в этот день — всегда */
export function ownFactors(days: Days, ymd: string, max = 8): string[] {
  const n = new Map<string, number>();
  for (const d of Object.values(days)) for (const f of factorsOf(d)) if (!f.startsWith('f:')) n.set(f, (n.get(f) ?? 0) + 1);
  const list = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([f]) => f);
  const here = factorsOf(days[ymd]).filter((f) => !f.startsWith('f:'));
  return [...new Set([...list.slice(0, max), ...here])];
}

// ---------- Связь с настроением ----------

/** Дней с меткой и дней без неё — не меньше стольких */
export const MIN_DAYS = 5;
/** Хороший день: 🙂 и лучше */
const GOOD = 4;
/** Смотрим на последний год: давнее — уже про другую жизнь */
const WINDOW = 365;

export interface MoodLink {
  id: string;
  kind: 'factor' | 'habit';
  icon: string;
  name: string;
  /** доля хороших дней с меткой и без неё, 0..1 */
  withGood: number;
  noGood: number;
  withDays: number;
  noDays: number;
  /** на сколько настроение выше (ниже) в дни с меткой, по шкале 1–5 */
  diff: number;
}

export interface MoodLinks {
  /** заметные связи: сильные — первыми */
  links: MoodLink[];
  /** сколько ещё дней с отметками нужно ближайшей метке; 0 — данных уже хватает; null — отмечать нечего */
  need: number | null;
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const share = (a: number[]) => a.filter((x) => x >= GOOD).length / a.length;
/** Дисперсия; не меньше 0,2: пять одинаковых дней подряд ещё не закон */
const variance = (a: number[], m: number) => Math.max(0.2, a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1));

/** Разница заметна: больше двух стандартных ошибок, и хороших дней с меткой больше (меньше) хотя бы на 15% */
function compare(yes: number[], no: number[]): Pick<MoodLink, 'withGood' | 'noGood' | 'diff'> | null {
  const a = mean(yes);
  const b = mean(no);
  const diff = a - b;
  const se = Math.sqrt(variance(yes, a) / yes.length + variance(no, b) / no.length);
  const withGood = share(yes);
  const noGood = share(no);
  if (Math.abs(diff) < 0.3 || Math.abs(diff) < 2 * se || (withGood - noGood) * Math.sign(diff) < 0.15) return null;
  return { withGood, noGood, diff };
}

export function moodLinks(days: Days, habits: Habit[], today: string): MoodLinks {
  const from = addDaysYmd(today, -WINDOW + 1);
  const scored: { ymd: string; s: number; f: string[] }[] = [];
  for (const [ymd, d] of Object.entries(days)) {
    if (ymd < from || ymd > today) continue;
    const s = moodScore(d?.mood);
    if (s != null) scored.push({ ymd, s, f: factorsOf(d) });
  }
  // дни до первой метки — не «дни без спорта»: тогда просто ещё не отмечали
  const first = scored.reduce<string | null>((m, x) => (x.f.length && (!m || x.ymd < m) ? x.ymd : m), null);
  const marked = first ? scored.filter((x) => x.ymd >= first) : [];

  const cands: { id: string; kind: MoodLink['kind']; icon: string; name: string; yes: number[]; no: number[] }[] = [];
  for (const id of new Set(marked.flatMap((x) => x.f))) {
    const f = factorOf(id);
    if (f) cands.push({ ...f, kind: 'factor', yes: marked.filter((x) => x.f.includes(id)).map((x) => x.s), no: marked.filter((x) => !x.f.includes(id)).map((x) => x.s) });
  }
  for (const h of habits) {
    if (!isActiveHabit(h) || isQuit(h)) continue;
    const yes: number[] = [];
    const no: number[] = [];
    for (const x of scored) {
      if (doneOn(days, h, x.ymd)) yes.push(x.s);
      // сегодня ещё не вечер; пропуск и пауза — не «не сделал»
      else if (x.ymd !== today && isDueOn(days, h, x.ymd) && !frozenOn(days, h, x.ymd)) no.push(x.s);
    }
    if (yes.length) cands.push({ id: h.id, kind: 'habit', icon: h.icon ?? '', name: h.name, yes, no });
  }

  const links: MoodLink[] = [];
  let need: number | null = null;
  for (const c of cands) {
    const miss = Math.max(0, MIN_DAYS - c.yes.length) + Math.max(0, MIN_DAYS - c.no.length);
    // привычка без пропусков «дней без» не наберёт — на неё не киваем
    if (c.kind === 'factor' || miss === 0) need = need === null ? miss : Math.min(need, miss);
    if (miss) continue;
    const r = compare(c.yes, c.no);
    if (r) links.push({ id: c.id, kind: c.kind, icon: c.icon, name: c.name, withDays: c.yes.length, noDays: c.no.length, ...r });
  }
  links.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return { links, need };
}

export const percent = (v: number) => Math.round(v * 100);
