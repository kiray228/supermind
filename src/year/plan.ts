/**
 * «План на год»: до трёх целей, у каждой первый шаг и, по желанию, привычка-помощник; слово года; картинка.
 * Здесь только правила без состояния (тесты гоняют их в Node).
 *
 * Хранится в настройках раздела «Цели» под своим ключом года (prefs['year:2027']). Старые версии чужие ключи настроек
 * не трогают, а слияние двух устройств берёт каждый ключ отдельно — план не пропадёт ни там, ни там.
 */
import type { ArtFormat, ArtStyle } from './art/draw';
import type { Goal, GoalsData, TaskLookup } from '../goals/model';
import { goalProgress, linkedTaskIds, stepDone, targetNow } from '../goals/model';

export const MAX_GOALS = 3;
export const WORD_MAX = 40;

export interface YearHabit {
  name: string;
  icon?: string;
  /** привычка уже есть у человека */
  id?: string;
}

export interface YearItem {
  id: string;
  title: string;
  emoji: string;
  /** подсказка, из которой взята цель (этапы и способ счёта) */
  idea?: string;
  areaId?: string;
  /** '' — без срока (только у целей, которые уже были) */
  deadline: string;
  step: string;
  habit?: YearHabit;
  /** настоящая цель: у черновика — выбранная из своих, у готового плана есть у всех */
  goalId?: string;
  /** шаг, который создал план: правка меняет его, а не добавляет второй */
  stepId?: string;
}

/** Как человек настроил картинку */
export interface YearLook {
  style?: ArtStyle;
  format?: ArtFormat;
  /** какие цели убраны с картинки */
  hide?: string[];
  noWord?: boolean;
}

export interface YearPlan {
  items: YearItem[];
  word: string;
  /** черновик: на каком экране остановились */
  at?: number;
  /** план готов: цели созданы */
  doneAt?: number;
  /** приглашение на «Сегодня» убрали крестиком */
  off?: boolean;
  look?: YearLook;
}

export type YearKey = `year:${number}`;
export const yearKey = (year: number): YearKey => `year:${year}`;

/** С 1 декабря планируют следующий год, в остальное время — текущий */
export function planYear(today: string): number {
  const y = Number(today.slice(0, 4));
  return today.slice(5) >= '12-01' ? y + 1 : y;
}

/** Приглашение на «Сегодня»: с 1 декабря по 15 февраля */
export function inSeason(today: string): boolean {
  const md = today.slice(5);
  return md >= '12-01' || md <= '02-15';
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** План из сохранённого: битое и лишнее отбрасывается */
export function normalizePlan(raw: unknown): YearPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<YearPlan>;
  const items = (Array.isArray(p.items) ? p.items : [])
    .filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id)
    .slice(0, MAX_GOALS)
    .map((x): YearItem => {
      const h = x.habit && typeof x.habit === 'object' && typeof x.habit.name === 'string' && x.habit.name ? x.habit : undefined;
      return {
        id: x.id,
        title: str(x.title, 200),
        emoji: str(x.emoji, 16) || '🎯',
        deadline: YMD.test(x.deadline) ? x.deadline : '',
        step: str(x.step, 200),
        ...(typeof x.idea === 'string' ? { idea: x.idea } : {}),
        ...(typeof x.areaId === 'string' ? { areaId: x.areaId } : {}),
        ...(h ? { habit: { name: h.name, ...(typeof h.icon === 'string' ? { icon: h.icon } : {}), ...(typeof h.id === 'string' ? { id: h.id } : {}) } } : {}),
        ...(typeof x.goalId === 'string' ? { goalId: x.goalId } : {}),
        ...(typeof x.stepId === 'string' ? { stepId: x.stepId } : {}),
      };
    });
  const l = p.look && typeof p.look === 'object' ? p.look : undefined;
  return {
    items,
    word: str(p.word, WORD_MAX),
    ...(typeof p.at === 'number' && p.at > 0 ? { at: Math.floor(p.at) } : {}),
    ...(typeof p.doneAt === 'number' ? { doneAt: p.doneAt } : {}),
    ...(p.off === true ? { off: true } : {}),
    ...(l ? { look: { ...l, hide: Array.isArray(l.hide) ? l.hide.filter((x) => typeof x === 'string') : [] } } : {}),
  };
}

export const planOf = (d: Pick<GoalsData, 'prefs'> | null | undefined, year: number): YearPlan | null => normalizePlan(d?.prefs[yearKey(year)]);

/** Черновик: начат, но не закончен */
export const isDraft = (p: YearPlan | null): boolean => !!p && !p.doneAt && (p.items.length > 0 || !!p.word.trim());

/** Приглашать ли на «Сегодня» */
export const invites = (p: YearPlan | null, today: string): boolean => inSeason(today) && !p?.doneAt && !p?.off;

export interface PlanRow {
  item: YearItem;
  goal: Goal;
  pct: number;
}

/** Цели готового плана, которые ещё есть: удалённые и убранные в архив не считаем */
export function planRows(p: YearPlan, goals: readonly Goal[], look: TaskLookup): PlanRow[] {
  const out: PlanRow[] = [];
  for (const item of p.items) {
    const goal = item.goalId ? goals.find((g) => g.id === item.goalId) : undefined;
    if (goal && goal.status !== 'archived') out.push({ item, goal, pct: goalProgress(goal, look) });
  }
  return out;
}

/** Итог строкой: сколько целей и средний прогресс */
export function planScore(rows: readonly PlanRow[]): { n: number; pct: number; done: number } {
  const n = rows.length;
  const pct = n ? rows.reduce((s, r) => s + r.pct, 0) / n : 0;
  return { n, pct: pct >= 100 ? 100 : Math.min(99, Math.round(pct)), done: rows.filter((r) => r.goal.status === 'done').length };
}

/** Концы кварталов года, которые ещё впереди */
export function quarterEnds(year: number, today: string): string[] {
  return ['03-31', '06-30', '09-30', '12-31'].map((x) => `${year}-${x}`).filter((d) => d >= today);
}

/** Шаги цели видны на «Сегодня»? У копилки и числа, которое уже растёт, там своё действие */
export function stepShows(g: Goal, look: TaskLookup): boolean {
  if (g.status !== 'active' || g.mode === 'savings') return false;
  if (g.mode === 'tasks') return !linkedTaskIds(g).some((id) => look(id) && !look(id)!.done);
  if (g.mode !== 'target') return true;
  const tg = targetNow(g);
  return !tg || (tg.current === tg.start && !g.stages.some((st) => st.steps.some((s) => stepDone(s, look))));
}

const nameKey = (s: string) => s.trim().toLocaleLowerCase();
export const sameText = (a: string, b: string) => nameKey(a) === nameKey(b);

/** Пункт плана из цели, которая уже есть у человека */
export function itemFromGoal(g: Goal, id: string): YearItem {
  return { id, title: g.title, emoji: g.emoji, deadline: g.deadline ?? '', step: '', goalId: g.id, ...(g.areaId ? { areaId: g.areaId } : {}) };
}

/**
 * Готовый план открыли поправить: название, срок и шаг берём из самих целей — их могли изменить в «Целях».
 * Удалённых целей в правке нет; шаг, который уже сделан, поправить нельзя — поле пустое.
 */
export function planForEdit(p: YearPlan, goals: readonly Goal[], look: TaskLookup): YearPlan {
  const items = planRows(p, goals, look).map(({ item, goal }) => {
    const { step: _s, stepId, areaId: _a, ...rest } = item;
    const st = stepId ? goal.stages.flatMap((x) => x.steps).find((x) => x.id === stepId) : undefined;
    const open = st && !stepDone(st, look);
    return {
      ...rest,
      title: goal.title,
      emoji: goal.emoji,
      deadline: goal.deadline ?? '',
      ...(goal.areaId ? { areaId: goal.areaId } : {}),
      step: open ? st.title : '',
      ...(open ? { stepId } : {}),
    };
  });
  return { ...p, items };
}
