/**
 * Привычки таблицей: строка — день, столбец — привычка. 1 — сделано, 0 — было по плану, но не сделано, пусто — не по плану;
 * у счётчика — сколько раз. Рядом — записи к отметкам и настроение. Чистая функция, tests/diaryExport.test.ts
 */
import type { Habit, PlannerData } from '../types';
import { t } from '../i18n/index';
import { csvCell, safeText } from '../io/csvText';
import { addDaysYmd } from '../utils/mapTasks';
import { moodName } from '../journal/moods';
import { byOrder, countOn, doneOn, existedOn, frozenOn, isCounter, isQuit, scheduledOn, touchedOn } from './model';
import { dayNoteOf } from './dayNotes';
import { quitFromOf, slipOn } from './quit';

type Days = PlannerData['days'];

function cell(days: Days, h: Habit, ymd: string, today: string): string {
  const day = days[ymd];
  if (isQuit(h)) return slipOn(day, h) ? t('срыв') : ymd >= quitFromOf(h, today) ? '1' : '';
  const n = countOn(day, h);
  if (isCounter(h) ? n > 0 : doneOn(days, h, ymd)) return isCounter(h) ? String(n) : '1';
  if (frozenOn(days, h, ymd)) return t('пропуск');
  // сегодня ещё не кончилось; до создания и в архиве привычки не ждали
  return ymd < today && !h.archived && existedOn(h, ymd) && scheduledOn(h, ymd) ? '0' : '';
}

/** null — отметок ещё нет */
export function habitsCsv(p: PlannerData, today: string): string | null {
  const alive = p.habits.filter((h) => !h.deleted);
  const habits = [...byOrder(alive.filter((h) => !h.archived)), ...byOrder(alive.filter((h) => h.archived))];
  const marked = Object.keys(p.days)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today && (!!p.days[d].mood || habits.some((h) => touchedOn(p.days[d], h.id))))
    .sort();
  if (!marked.length) return null;
  const noted = new Set(habits.filter((h) => marked.some((d) => dayNoteOf(p.days[d], h.id))).map((h) => h.id));
  const moods = marked.some((d) => p.days[d].mood);
  const head = [t('Дата')];
  for (const h of habits) {
    const name = h.archived ? t('{name} (архив)', { name: h.name }) : h.name;
    head.push(name);
    if (noted.has(h.id)) head.push(t('{name}: запись', { name }));
  }
  if (moods) head.push(t('Настроение'));
  const rows = [head];
  // все дни подряд, и пустые: по таблице видно пропуски, а график в Excel не рвётся
  for (let d = marked[0]; d <= today; d = addDaysYmd(d, 1)) {
    const row = [d];
    for (const h of habits) {
      row.push(cell(p.days, h, d, today));
      if (noted.has(h.id)) row.push(dayNoteOf(p.days[d], h.id));
    }
    if (moods) row.push(moodName(p.days[d]?.mood));
    rows.push(row);
  }
  return '\uFEFF' + rows.map((r) => r.map((x) => csvCell(safeText(x))).join(';')).join('\r\n') + '\r\n';
}
