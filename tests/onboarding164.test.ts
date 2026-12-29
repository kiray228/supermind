/** Знакомство 1.64: выбор, первое дело и «Первые шаги» */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fixtures/appHooks.ts';

const { INTERESTS, panelFor, parsePicks, PICK_MAX, togglePick } = await import('../src/onboarding/picks.ts');
const { branchesOf, remindText, sameWhen, taskRemind, whenChoices, whenFromText } = await import('../src/onboarding/deed.ts');
const { firstSteps, hasHistory, stepIds } = await import('../src/onboarding/checklist.ts');
const { parseTask } = await import('../src/tasks/parse.ts');
type Interest = import('../src/onboarding/picks.ts').Interest;
type ChecklistInput = import('../src/onboarding/checklist.ts').ChecklistInput;
type TaskItem = import('../src/tasks/model.ts').TaskItem;

const at = (h: number, m = 0) => new Date(2026, 11, 29, h, m);

test('плитки: до трёх, первая остаётся первой, лишнее нажатие ничего не заменяет', () => {
  let p: Interest[] = [];
  for (const x of ['goals', 'finance', 'habits', 'notes'] as Interest[]) p = togglePick(p, x);
  assert.deepEqual(p, ['goals', 'finance', 'habits']);
  assert.equal(p.length, PICK_MAX);
  assert.deepEqual(togglePick(p, 'goals'), ['finance', 'habits']);
});

test('панель: «Сегодня» и выбранное; не помещается — уступают «Задачи», они и так на «Сегодня»', () => {
  assert.deepEqual(panelFor(['habits']), ['today', 'habits', 'home']);
  assert.deepEqual(panelFor(['notes', 'goals']), ['today', 'notes', 'goals']);
  assert.deepEqual(panelFor(['tasks', 'finance', 'habits']), ['today', 'finance', 'habits']);
  assert.deepEqual(panelFor(['goals', 'finance', 'habits']), ['today', 'goals', 'finance']);
  for (const x of INTERESTS) assert.ok(panelFor([x.id]).includes(x.id), x.id);
});

test('сохранённый выбор: мусор и повторы не мешают', () => {
  assert.deepEqual(parsePicks('goals,goals,brain,,notes'), ['goals', 'notes']);
  assert.deepEqual(parsePicks(null), []);
  assert.deepEqual(parsePicks('tasks,finance,habits,goals'), ['tasks', 'finance', 'habits']);
});

test('когда напомнить: вечер предлагаем, пока он впереди; завтра — всегда последним', () => {
  assert.deepEqual(whenChoices(at(9)), [{ date: '2026-12-29', time: '19:00' }, { date: '2026-12-30', time: '10:00' }]);
  assert.deepEqual(whenChoices(at(18, 30)), [{ date: '2026-12-30', time: '10:00' }]);
  assert.deepEqual(whenChoices(new Date(2026, 11, 31, 23, 59)), [{ date: '2027-01-01', time: '10:00' }]);
});

test('день словами попадает в дело, без него — ничего не выдумываем', () => {
  const said = whenFromText(parseTask('завтра в 15 к врачу'));
  assert.equal(said?.time, '15:00');
  assert.ok(said?.date);
  assert.equal(whenFromText(parseTask('купить хлеб')), undefined);
  assert.ok(sameWhen({}, {}) && !sameWhen({ date: '2026-12-29' }, {}));
});

const task = (x: Partial<TaskItem>): TaskItem => ({ id: 't', title: 'Дело', status: 'todo', priority: 0, tags: [], subtasks: [], reminders: [0], order: 0, createdAt: 1, updatedAt: 1, ...x }) as TaskItem;

test('обещаем только то напоминание, которое придёт', () => {
  const now = at(12);
  const r = taskRemind(task({ date: '2026-12-30', time: '10:00' }), now.getTime());
  assert.equal(r && remindText(r, now), 'Напомним завтра в 10:00');
  assert.equal(taskRemind(task({ date: '2026-12-29', time: '10:00' }), now.getTime()), null, 'время уже прошло');
  assert.equal(taskRemind(task({}), now.getTime()), null, 'без даты напоминать не о чем');
  assert.equal(remindText({ kind: 'once', at: at(19).getTime() }, now), 'Напомним сегодня в 19:00');
  assert.match(remindText({ kind: 'once', at: new Date(2027, 0, 5, 9).getTime() }, now), /5 января в 09:00/);
  assert.equal(remindText({ kind: 'daily', time: '08:00' }, now), 'Напомним каждый день в 08:00');
});

test('готовые ветки карты: не больше четырёх, с запятыми других языков тоже', () => {
  assert.deepEqual(branchesOf('Билеты · Жильё · Что взять · Бюджет'), ['Билеты', 'Жильё', 'Что взять', 'Бюджет']);
  assert.deepEqual(branchesOf('切符、宿、持ち物、予算、他'), ['切符', '宿', '持ち物', '予算']);
});

const EMPTY: ChecklistInput = { tasks: { tasks: [], log: [] } as never, planner: { days: {}, habits: [] } as never, docs: [], finance: { transactions: [] }, goals: { goals: [] }, notes: { notes: [] }, notifications: false };
const ids = (x: ChecklistInput, done: boolean) => firstSteps(x).filter((s) => s.done === done).map((s) => s.id);

test('«Первые шаги»: сначала выбранное, не больше пяти, последним — уведомления', () => {
  assert.deepEqual(stepIds([]), ['task', 'habit', 'map', 'notify']);
  assert.deepEqual(stepIds(['finance', 'goals']), ['expense', 'goal', 'task', 'habit', 'notify']);
  assert.deepEqual(stepIds(['habits', 'notes', 'home']), ['habit', 'mark', 'note', 'map', 'notify']);
  for (const a of INTERESTS) for (const b of INTERESTS) assert.ok(stepIds([a.id, b.id]).length <= 5);
});

test('«Первые шаги» не предлагают уже сделанное и продолжают начатое', () => {
  assert.deepEqual(ids(EMPTY, true), []);
  const habit = { ...EMPTY, picks: ['habits'] as Interest[], planner: { days: {}, habits: [{ id: 'h', name: 'Пить воду' }] } as never };
  assert.deepEqual(ids(habit, true), ['habit']);
  assert.equal(firstSteps(habit).find((s) => !s.done)?.act, 'habit-mark');
  // первый стакан из восьми — уже отметка
  const glass = { ...habit, planner: { days: { '2026-12-29': { habitCounts: { h: 1 } } }, habits: [{ id: 'h', name: 'Пить воду' }] } as never };
  assert.deepEqual(ids(glass, true), ['habit', 'mark']);
  // привычку удалили, не отметив, — ведём в библиотеку, а не к пустому месту
  const gone = { ...habit, planner: { days: {}, habits: [{ id: 'h', name: 'Пить воду', deleted: true }] } as never };
  assert.ok(firstSteps(gone).filter((s) => s.id === 'habit' || s.id === 'mark').every((s) => !s.done && s.act === 'habit-new'));
  const money = { ...EMPTY, picks: ['finance', 'goals', 'notes'] as Interest[], finance: { transactions: [{}] } as never, goals: { goals: [{}] } as never, notes: { notes: [{}] } as never };
  assert.deepEqual(ids(money, true), ['expense', 'goal', 'note']);
});

test('у кого записи старше двух недель, «Первых шагов» нет — и по финансам, целям, заметкам тоже', () => {
  const now = at(12).getTime();
  const old = now - 40 * 86400000;
  assert.equal(hasHistory(EMPTY, now), false);
  assert.equal(hasHistory({ ...EMPTY, finance: { transactions: [{ createdAt: old }] } as never }, now), true);
  assert.equal(hasHistory({ ...EMPTY, notes: { notes: [{ createdAt: old }] } as never }, now), true);
  assert.equal(hasHistory({ ...EMPTY, goals: { goals: [{ createdAt: now }] } as never }, now), false);
});

test('знакомство — только после входа: без аккаунта не открывает его и ?onboarding=1', async () => {
  const { readFileSync } = await import('node:fs');
  const host = readFileSync(new URL('../src/onboarding/OnboardingHost.tsx', import.meta.url), 'utf8');
  const gate = host.indexOf('if (decided || !signedIn || !synced) return;');
  assert.ok(gate > 0 && gate < host.indexOf("takeParam('onboarding')"));
  // своего пути мимо входа у знакомства нет
  for (const f of ['Onboarding.tsx', 'OnboardingHost.tsx', 'DeedForm.tsx', 'saveDeed.ts']) assert.doesNotMatch(readFileSync(new URL(`../src/onboarding/${f}`, import.meta.url), 'utf8'), /sm-local-only/, f);
});

test('«Как пользоваться» — отдельной строкой в «Ещё», в вопросе поддержке и в настройках', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  for (const f of ['views/More.tsx', 'settings/AboutPage.tsx']) assert.match(src(f), /title=\{t\('Как пользоваться'\)\}.*onClick=\{openHowTo\}/, f);
  assert.match(src('ui/Support.tsx'), /onClick=\{toHowTo\}/);
});
