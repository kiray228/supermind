/**
 * Самопроверка приложения на симуляторе iPhone и эмуляторе Android (CI, .github/workflows/selftest.yml).
 * Попадает только в тестовую сборку (VITE_SELFTEST=1) — в магазинных версиях её нет.
 *
 * Сообщения идут в консоль строками «SMTEST {json}»: Capacitor в отладочной сборке переписывает консоль
 * в журнал устройства, CI их читает. «shot» — сигнал CI снять экран (ждём, пока снимет).
 *
 * Два запуска: первый создаёт данные во всех разделах и проверяет функции и плагины,
 * второй (после полного перезапуска приложения) — что всё сохранилось на устройстве.
 * Третий, только Android: CI убивает процесс экрана, как система при нехватке памяти («kill» — на глазах,
 * «kill-hidden» — у свёрнутого приложения), и приложение само возвращается на то же место.
 */
import { Capacitor } from '@capacitor/core';
import { t } from '../i18n/index';
import { useApp, type View } from '../store/appStore';

const SEED_KEY = 'sm-selftest-seed';
const KILL_KEY = 'sm-selftest-kill';
const MARK = 'Самопроверка';

type Kill = { step: number; docId: string; noteId: string };
type Seed = { docId: string; taskId: string; noteId: string; txId: string; habitId: string };

const out = (kind: string, data: Record<string, unknown> = {}) => console.log('SMTEST ' + JSON.stringify({ kind, ...data }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
let errors: string[] = [];

function watchErrors() {
  const push = (m: unknown) => {
    const s = m instanceof Error ? `${m.message}\n${(m.stack ?? '').split('\n').slice(0, 3).join('\n')}` : String(m);
    errors.push(s.slice(0, 400));
    out('error', { message: s.slice(0, 400) });
  };
  window.addEventListener('error', (e) => push(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => push(e.reason));
}

/** Верхняя и нижняя панели редактора — в пределах области карты, кнопки и подписи не обрезаны */
function editorLayoutProblems(): string[] {
  const stage = document.querySelector('.ed-stage')?.getBoundingClientRect();
  if (!stage) return ['нет области карты'];
  const out: string[] = [];
  for (const sel of ['.ed-top', '.ed-toolbar']) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el || !el.offsetParent) continue;
    const r = el.getBoundingClientRect();
    if (r.left < stage.left - 1 || r.right > stage.right + 1) out.push(`${sel}: ${Math.round(r.left)}–${Math.round(r.right)} px, а область карты ${Math.round(stage.left)}–${Math.round(stage.right)} px`);
  }
  const top = document.querySelector<HTMLElement>('.ed-top');
  if (top && top.scrollWidth > top.clientWidth + 1) out.push(`верхняя панель: кнопки не помещаются (${top.scrollWidth} > ${top.clientWidth} px)`);
  for (const b of document.querySelectorAll<HTMLElement>('.ed-toolbar .tb-btn')) if (b.scrollWidth > b.clientWidth + 1) out.push(`подпись «${b.textContent}» шире кнопки`);
  return out;
}

/** Проверка: исключение, превышение времени или ошибка страницы во время шага — провал */
async function check(name: string, fn: () => Promise<unknown> | unknown, timeoutMs = 15000) {
  const before = errors.length;
  const t0 = Date.now();
  try {
    const detail = await Promise.race([Promise.resolve().then(fn), sleep(timeoutMs).then(() => Promise.reject(new Error(`не уложились в ${timeoutMs / 1000} с`)))]);
    const pageErrors = errors.slice(before);
    if (pageErrors.length) throw new Error('ошибка на странице: ' + pageErrors[0]);
    pass++;
    out('pass', { name, ms: Date.now() - t0, detail: detail === undefined ? undefined : String(detail).slice(0, 200) });
  } catch (e) {
    fail++;
    out('fail', { name, ms: Date.now() - t0, message: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

/** Попросить CI снять экран и дать ему время */
async function shot(name: string) {
  await sleep(1200);
  out('shot', { name });
  // симулятор iPhone снимает экран 3–4 с (Android — меньше секунды): не уходить с экрана раньше
  await sleep(Capacitor.getPlatform() === 'ios' ? 7000 : 2500);
}

/** Плагины, без которых функции не работают (у каждой платформы свои) */
function expectedPlugins(): string[] {
  const common = ['App', 'Filesystem', 'LocalNotifications', 'Share', 'SplashScreen', 'SystemBars', 'SpeechRecognition', 'TextToSpeech', 'Health'];
  if (Capacitor.getPlatform() === 'android') return [...common, 'SmAlarm', 'SmCalendar', 'WidgetBridge', 'FocusGuard', 'StoreUpdate', 'StoreReview'];
  return [...common, 'FocusGuard', 'StoreReview', 'SmCalendar', 'SmAlarm'];
}

const CAL_TITLE = `${MARK}: в календарь`;

/** События календаря телефона за n дней с даты from: дата → названия (через сам плагин, без фильтра «свои задачи») */
async function calendarDays(title: string, from: string, n: number): Promise<string[]> {
  const { SmCalendar } = await import('../tasks/sync');
  const { addDaysYmd, fromYmd, toYmd } = await import('../utils/mapTasks');
  const { events } = await SmCalendar.listEvents({ from: fromYmd(from).getTime(), to: fromYmd(addDaysYmd(from, n)).getTime() });
  return events
    .filter((e) => e.title === title)
    .map((e) => (e.allDay ? new Date(e.begin).toISOString().slice(0, 10) : toYmd(new Date(e.begin))))
    // Android отдаёт и событие, которое начинается ровно в конце периода
    .filter((d) => d >= from && d < addDaysYmd(from, n))
    .sort();
}

/** Запись задач в календарь телефона и чтение событий — в настоящем календаре симулятора */
async function calendarChecks() {
  const sync = await import('../tasks/sync');
  const { ensureTasks, addTask, updateTask, trashTask, getTask, flushTasks, tasksData } = await import('../tasks/store');
  const { occurrences } = await import('../tasks/model');
  const { addDaysYmd, fromYmd, todayYmd } = await import('../utils/mapTasks');
  const ios = Capacitor.getPlatform() === 'ios';
  const today = todayYmd();
  const at = (d: string, h: number) => fromYmd(d).getTime() + h * 3600_000;
  let ready = false;

  await check('календарь телефона: доступ и список календарей', async () => {
    await ensureTasks();
    const a = await sync.SmCalendar.checkAccess();
    assert(a.granted, `симулятору не выдан доступ: ${JSON.stringify(a)}`);
    ready = true;
    return (await sync.listPhoneCalendars()).map((c) => `${c.name} (${c.account}, ${c.color}${c.writable ? '' : ', только чтение'}${c.primary ? ', основной' : ''})`).join('; ') || 'календарей нет — создаст свой';
  });
  if (!ready) return;

  await check('календарь телефона: записать, изменить, повторный проход, удалить', async () => {
    const t = addTask({ title: CAL_TITLE, date: addDaysYmd(today, 1), time: '10:00', duration: 45 });
    const whole = addTask({ title: `${CAL_TITLE}, весь день`, date: addDaysYmd(today, 2) });
    assert(t && whole, 'задачи не добавились');
    assert(await sync.enableCalendarSync(), 'запись не включилась');
    await sync.syncCalendar();
    assert((await sync.calendarAccess()).writing, 'переключатель не включился');
    const days = () => calendarDays(CAL_TITLE, today, 20);
    assert((await days()).join() === addDaysYmd(today, 1), `записано: ${await days()}`);
    const all = await calendarDays(whole.title, today, 20);
    assert(all.join() === whole.date, `на весь день: ${all}, нужно ${whole.date}`);
    const shown = await sync.phoneEvents(fromYmd(today).getTime(), fromYmd(addDaysYmd(today, 20)).getTime());
    assert(!shown.some((e) => e.title.startsWith(CAL_TITLE)), 'своя задача показана ещё раз как событие телефона');
    updateTask(t.id, { date: addDaysYmd(today, 4) });
    await sync.syncCalendar();
    await sync.syncCalendar();
    assert((await days()).join() === addDaysYmd(today, 4), `после переноса: ${await days()}`);
    trashTask(whole.id);
    await sync.syncCalendar();
    assert(!(await calendarDays(whole.title, today, 20)).length, 'событие удалённой задачи осталось');
    await flushTasks();
  }, 30000);

  // повторы календаря телефона — в те же дни, что в SuperMind
  type Rule = NonNullable<NonNullable<ReturnType<typeof getTask>>['repeat']>;
  const weekday = fromYmd(today).getDay();
  const next = (day: number) => {
    let d = today;
    while (fromYmd(d).getDate() !== day) d = addDaysYmd(d, 1);
    return d;
  };
  const rules: { name: string; repeat: Rule; date?: string; time?: string; move?: number; days?: number }[] = [
    { name: 'раз в 2 дня', repeat: { freq: 'daily', interval: 2 }, time: '08:00', days: 60 },
    { name: 'пн, ср, пт', repeat: { freq: 'weekly', interval: 1, weekdays: [1, 3, 5] }, days: 60 },
    { name: 'раз в 2 недели', repeat: { freq: 'weekly', interval: 2, weekdays: [weekday] }, time: '09:30', days: 100 },
    { name: '31-го числа', repeat: { freq: 'monthly', interval: 1, day: 31 } },
    { name: '30-го числа', repeat: { freq: 'monthly', interval: 1, day: 30 }, time: '11:00' },
    { name: '30-го числа, начиная с 30-го', date: next(30), repeat: { freq: 'monthly', interval: 1, day: 30 } },
    { name: '29-го числа, раз в 2 месяца', repeat: { freq: 'monthly', interval: 2, day: 29 }, days: 800 },
    // Android не считает первый повтор, если он стоит на другом числе: в ограниченной серии будет на один больше
    { name: '5-го числа', repeat: { freq: 'monthly', interval: 1, day: 5, ...(ios ? { count: 6 } : {}) }, time: '11:00' },
    { name: 'последний день месяца', repeat: { freq: 'monthly', interval: 1, lastDay: true }, time: '12:00' },
    { name: 'первый понедельник', repeat: { freq: 'monthly', interval: 1, monthWeek: { n: 1, wd: 1 } } },
    { name: 'последняя пятница', repeat: { freq: 'monthly', interval: 1, monthWeek: { n: -1, wd: 5 } }, time: '18:00' },
    { name: 'раз в год', repeat: { freq: 'yearly', interval: 1 }, days: 1200 },
    { name: 'раз в год, этот раз перенесли', repeat: { freq: 'yearly', interval: 1 }, move: 3, days: 1200 },
    { name: 'раз в год, этот раз раньше', repeat: { freq: 'yearly', interval: 1 }, move: -3, days: 1200 },
    // от сегодняшнего числа не зависят: конец месяца через Новый год и 29 февраля
    { name: 'раз в год, 31-го, перенесли', date: next(31), repeat: { freq: 'yearly', interval: 1 }, move: 3, days: 1200 },
    { name: 'раз в год, 29 февраля', date: '2028-02-29', repeat: { freq: 'yearly', interval: 1 }, days: 1400 },
    { name: '5 раз', repeat: { freq: 'daily', interval: 1, count: 5 }, time: '07:00', days: 60 },
    { name: 'до даты, со временем', repeat: { freq: 'daily', interval: 1, until: addDaysYmd(today, 9) }, time: '23:30', days: 60 },
    { name: 'до даты, весь день', repeat: { freq: 'daily', interval: 1, until: addDaysYmd(today, 9) }, days: 60 },
    { name: 'с пропусками', repeat: { freq: 'daily', interval: 1, count: 12, skip: [addDaysYmd(today, 3), addDaysYmd(today, 6)] }, time: '06:15', days: 60 },
    { name: 'с пропусками, весь день', repeat: { freq: 'daily', interval: 1, count: 12, skip: [addDaysYmd(today, 3), addDaysYmd(today, 6)] }, days: 60 },
  ];
  {
    const added = rules.map((r) => {
      const t = addTask({ title: `${MARK}: повтор — ${r.name}`, date: r.date ?? today, time: r.time, repeat: r.repeat });
      if (t && r.move) updateTask(t.id, { date: addDaysYmd(t.date!, r.move) });
      return { r, id: t?.id ?? '' };
    });
    await check('календарь телефона: запись повторяющихся задач', () => sync.syncCalendar(), 60000);
    const compare = async (r: (typeof rules)[number], id: string) => {
      const t = getTask(id);
      assert(t, 'задачи нет');
      const n = r.days ?? 400;
      const day = t.repeat?.freq === 'monthly' ? (t.repeat.day ?? 0) : 0;
      // 29-е и 30-е без февраля — там, где календарь не понимает точного правила (src/tasks/ics.ts)
      const noFeb = day > 28 && day < 31 && (!ios || fromYmd(t.date!).getDate() !== day);
      const want = occurrences(t, today, addDaysYmd(today, n - 1)).filter((d) => !noFeb || d === t.date || d.slice(5, 7) !== '02' || d.endsWith(`-${day}`));
      const got = await calendarDays(t.title, today, n);
      assert(want.length > 0 && got.join() === want.join(), `в SuperMind ${want.length}: ${want.slice(0, 14).join(' ')}; в календаре ${got.length}: ${got.slice(0, 14).join(' ')}`);
      return `${got.length} раз: ${got.slice(0, 4).join(', ')}…`;
    };
    for (const { r, id } of added) await check(`календарь телефона: повтор «${r.name}»`, () => compare(r, id));
    // выполнили — серия начинается со следующей даты, прежние события не остаются
    await check('календарь телефона: повтор после выполнения', async () => {
      const { toggleDone } = await import('../tasks/store');
      const { r, id } = added[added.length - 2];
      toggleDone(id);
      await sync.syncCalendar();
      return compare(r, id);
    });
    added.forEach(({ id }) => trashTask(id));
    await check('календарь телефона: удаление повторяющихся', async () => {
      await sync.syncCalendar();
      const { events } = await sync.SmCalendar.listEvents({ from: at(today, 0), to: at(addDaysYmd(today, 1200), 0) });
      const left = events.filter((e) => e.title.includes(': повтор — ')).map((e) => e.title);
      assert(!left.length, `осталось ${left.length}: ${[...new Set(left)].join('; ')}`);
    }, 30000);

  }

  if (ios) {
    await check('календарь телефона: чужое событие видно и не меняется', async () => {
      const title = 'Событие из «Календаря»';
      const { id } = await sync.SmCalendar.upsertEvent({ title, description: 'без подписи', start: at(today, 15), end: at(today, 16), allDay: false });
      const { deleted } = await sync.SmCalendar.deleteEvents({ ids: [id] });
      assert(deleted === 0, 'удалили чужое событие');
      const r = await sync.SmCalendar.upsertEvent({ id, taskId: 'нет-такой', title: 'Подмена', description: '— SuperMind', start: at(today, 1), end: at(today, 2), allDay: false });
      assert(r.id !== id, 'изменили чужое событие');
      await sync.SmCalendar.deleteEvents({ ids: [r.id] });
      const shown = await sync.phoneEvents(at(today, 0), at(addDaysYmd(today, 1), 0));
      const e = shown.find((x) => x.eventId === id);
      assert(e && e.title === title && e.begin === at(today, 15) && e.end === at(today, 16), `в SuperMind: ${JSON.stringify(shown).slice(0, 300)}`);
    });

    await check('календарь телефона: второе устройство с тем же iCloud не создаёт копию', async () => {
      // как другое устройство: список записанных событий пуст, а событие в календаре уже есть
      const { set } = await import('../store/kv');
      await set('calsync', {});
      updateTask(tasksData()!.tasks.find((t) => t.title === CAL_TITLE)!.id, { notes: 'правка на втором устройстве' });
      await sync.syncCalendar();
      const got = await calendarDays(CAL_TITLE, today, 20);
      assert(got.length === 1, `событий: ${got.length}`);
    });
  }

  await check('экран: настройки календаря', async () => {
    (await import('../settings/nav')).openSettings('calendar');
    const find = (...names: string[]) => [...document.querySelectorAll<HTMLElement>('.ls-switch-row')].find((r) => names.some((n) => r.innerText.includes(n)));
    const on = (r?: HTMLElement) => r?.querySelector<HTMLInputElement>('input')?.checked ?? r?.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'true';
    // переключатели узнают о доступе у телефона: на медленном эмуляторе ответ приходит позже экрана
    let write: HTMLElement | undefined;
    let show: HTMLElement | undefined;
    for (let i = 0; i < 20 && !(on(write) && on(show)); i++) {
      await sleep(500);
      write = find('Синхронизировать задачи с календарём', 'Sync tasks with the calendar');
      show = find('События телефона', 'Phone events');
    }
    assert(write && show, 'переключателей нет');
    assert(on(write) && on(show), `включены: запись — ${on(write)}, события — ${on(show)}; доступ: ${JSON.stringify(await sync.calendarAccess())}`);
    // раздел ещё достраивается: первая прокрутка может сброситься
    for (let i = 0; i < 3; i++) {
      write.scrollIntoView({ block: 'center', behavior: 'instant' });
      await sleep(500);
    }
    await shot('settings-calendar');
  }, 30000);
}

async function screens(docId: string) {
  const { openDoc, leaveEditor } = await import('../actions');
  const views: View[] = ['today', 'home', 'notes', 'more', 'tasks', 'calendar', 'habits', 'finance', 'goals', 'focus', 'progress', 'assistant', 'board', 'settings', 'health'];
  for (const v of views) {
    await check(`экран: ${v}`, async () => {
      useApp.getState().go(v);
      await sleep(1500);
      assert(useApp.getState().view === v, `открылся «${useApp.getState().view}» вместо «${v}»`);
      assert(!document.querySelector('.view-crash'), 'раздел упал (экран ошибки)');
      const text = document.getElementById('root')?.innerText.trim() ?? '';
      assert(text.length > 20, 'экран пустой');
      await shot(v);
    }, 20000);
  }
  await check('экран: карта в редакторе', async () => {
    await openDoc(docId);
    await sleep(1500);
    assert(useApp.getState().view === 'editor', 'редактор не открылся');
    assert(!document.querySelector('.view-crash'), 'редактор упал');
    await shot('editor');
    // на медленном iPad-симуляторе снимок иногда опаздывает и ловит уже «Сегодня» — второй кадр позже
    if (Capacitor.getPlatform() === 'ios') await shot('editor-2');
  }, 40000);
  // 1.59: на iPad (и в узком окне) с открытой панелью свойств нижняя панель вылезала за края карты,
  // а её тень лежала серой полосой внизу; верхняя уезжала под панель свойств
  await check('редактор: панели помещаются в области карты', () => {
    assert(useApp.getState().view === 'editor', 'редактор не открыт');
    const bad = editorLayoutProblems();
    assert(!bad.length, bad.join('; '));
    const stage = document.querySelector('.ed-stage')!.getBoundingClientRect();
    return `область карты ${Math.round(stage.width)} px${document.querySelector('.editor.panel-open') ? ', панель свойств открыта' : ''}`;
  });
  await leaveEditor('today').catch(() => undefined);
  await check('экран: голосовые команды', async () => {
    const { useVoice } = await import('../voice/state');
    useVoice.setState({ open: true });
    await sleep(1500);
    const text = document.getElementById('root')?.innerText ?? '';
    assert(!/not implemented/i.test(text), 'на экране «plugin is not implemented»');
    await shot('voice');
    useVoice.setState({ open: false });
  }, 20000);
}

async function firstRun() {
  const seed: Partial<Seed> = {};

  out('phase', { phase: 1 });
  await shot('start');

  await check('платформа', () => {
    const p = Capacitor.getPlatform();
    assert(Capacitor.isNativePlatform(), `не нативное приложение (${p})`);
    return p;
  });

  for (const name of expectedPlugins()) {
    await check(`плагин ${name}`, () => assert(Capacitor.isPluginAvailable(name), `плагин «${name}» не подключён`));
  }

  await check('версия приложения', async () => {
    const { App } = await import('@capacitor/app');
    const info = await App.getInfo();
    return `${info.version} (${info.build})`;
  });

  // --- данные во всех разделах ---
  await check('карта: создать, ветки, отмена, сохранение', async () => {
    const { newDoc, useDoc, flushSave } = await import('../store/docStore');
    const { createAndOpen, leaveEditor } = await import('../actions');
    const { loadDoc } = await import('../store/db');
    const doc = newDoc(`${MARK}: карта`);
    await createAndOpen(doc);
    const st = useDoc.getState();
    const root = st.sheet()!.root;
    const a = st.addChild(root.id, 'Ветка 1');
    const b = st.addChild(root.id, 'Ветка 2');
    assert(a && b, 'ветки не добавились');
    st.addChild(root.id, 'Лишняя');
    useDoc.getState().undo();
    const kids = useDoc.getState().sheet()!.root.children.map((c) => c.text);
    assert(kids.length === 2 && !kids.includes('Лишняя'), `после отмены ветки: ${kids.join(', ')}`);
    await flushSave(true);
    await leaveEditor('today');
    const saved = await loadDoc(doc.id);
    assert(saved && !('locked' in saved), 'карта не сохранилась в базе');
    assert(saved.sheets[0].root.children.length === 2, 'в базе не те ветки');
    seed.docId = doc.id;
  });

  await check('задачи: умный ввод', async () => {
    const { parseTask } = await import('../tasks/parse');
    const p = parseTask('позвонить маме завтра в 18:30 каждый понедельник');
    assert(p.title.startsWith('позвонить маме'), `название: «${p.title}»`);
    assert(p.time === '18:30', `время: ${p.time}`);
    assert(p.date && p.repeat, 'не распознались дата или повтор');
    return `${p.date} ${p.time}`;
  });

  await check('задачи: добавить, выполнить, сохранить', async () => {
    const { ensureTasks, addTask, toggleDone, flushTasks, getTask } = await import('../tasks/store');
    await ensureTasks();
    const t = addTask({ title: `${MARK}: задача` });
    assert(t, 'задача не добавилась');
    toggleDone(t.id);
    assert(getTask(t.id)?.done, 'не отметилась выполненной');
    toggleDone(t.id);
    await flushTasks();
    seed.taskId = t.id;
  });

  await check('заметки: создать и сохранить текст', async () => {
    const { ensureNotes, createNote, saveNoteBody, flushNotes, loadNoteBody } = await import('../notes/store');
    const { newBlock } = await import('../notes/model');
    await ensureNotes();
    const n = createNote({ title: `${MARK}: заметка` });
    assert(n, 'заметка не создалась');
    saveNoteBody(n.id, { title: `${MARK}: заметка`, blocks: [newBlock('p', { text: 'Текст самопроверки' })], updatedAt: Date.now() });
    await flushNotes();
    const body = await loadNoteBody(n.id);
    assert(body.blocks.some((b) => b.text === 'Текст самопроверки'), 'текст заметки не сохранился');
    seed.noteId = n.id;
  });

  await check('привычки: создать и отметить', async () => {
    const { loadPlanner, savePlanner } = await import('../store/db');
    const { toggleHabitOn } = await import('../habits/store');
    const { todayYmd } = await import('../utils/mapTasks');
    const p = await loadPlanner();
    const habit = { id: `selftest-${Date.now()}`, name: `${MARK}: привычка`, color: '#3b82f6', icon: '✅' };
    await savePlanner({ ...p, habits: [...(p.habits ?? []), habit] });
    const done = await toggleHabitOn(habit, todayYmd());
    assert(done, 'привычка не отметилась');
    seed.habitId = habit.id;
  });

  await check('финансы: добавить трату', async () => {
    const { ensureFinance, addTransaction, flushFinance } = await import('../finance/store');
    const { todayYmd } = await import('../utils/mapTasks');
    const d = await ensureFinance();
    const acc = d.accounts[0];
    const cat = d.categories.find((c) => c.kind === 'expense');
    assert(acc, 'нет ни одного счёта');
    const tx = addTransaction({ type: 'expense', amount: 1234, accountId: acc.id, categoryId: cat?.id, date: todayYmd(), note: `${MARK}: трата` }, { silent: true });
    assert(tx, 'трата не добавилась');
    await flushFinance();
    seed.txId = tx.id;
  });

  // метка для второго запуска — сразу после данных: Android пишет localStorage на диск с задержкой,
  // а до перезапуска ещё минута проверок
  try {
    localStorage.setItem(SEED_KEY, JSON.stringify(seed));
  } catch {
    /* без хранилища второй запуск ничего не проверит */
  }

  // --- возможности телефона ---
  await check('уведомления: поставить и снять напоминание', async () => {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const perm = await LocalNotifications.checkPermissions();
    const id = 987654;
    // неточное: точное на Android 14+ без разрешения само открыло бы экран настроек
    await LocalNotifications.schedule({
      notifications: [{ id, title: MARK, body: 'проверка', schedule: { at: new Date(Date.now() + 86_400_000) }, isExactNotification: false }],
    });
    const pending = await LocalNotifications.getPending();
    const found = pending.notifications.some((n) => Number(n.id) === id);
    await LocalNotifications.cancel({ notifications: [{ id }] });
    assert(found, 'напоминание не попало в очередь');
    return `разрешение: ${perm.display}`;
  });

  // iPhone хранит 64 уведомления на приложение: при многих напоминаниях в день пропадали ближайшие
  await check('уведомления: ближайшие напоминания не вытесняются дальними', async () => {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const { ensureTasks, addTask, trashTask, flushTasks } = await import('../tasks/store');
    const { syncSoon } = await import('../tasks/sync');
    const { addDaysYmd, todayYmd } = await import('../utils/mapTasks');
    const today = todayYmd();
    const perm = (await LocalNotifications.checkPermissions()).display;
    if (perm !== 'granted') return `пропущено: разрешение ${perm}`;
    // что делает сама система, если поставить больше, чем помещается (для журнала)
    let system = '';
    if (Capacitor.getPlatform() === 'ios') {
      const ids = Array.from({ length: 80 }, (_, i) => 980_001 + i);
      await LocalNotifications.schedule({
        notifications: ids.map((id, i) => ({ id, title: MARK, body: 'предел', schedule: { at: new Date(Date.now() + (40 + i) * 86_400_000) }, isExactNotification: false })),
      });
      await sleep(1500);
      const kept = (await LocalNotifications.getPending()).notifications.map((n) => Number(n.id)).filter((id) => ids.includes(id)).sort((a, b) => a - b);
      system = `; из 80 система оставила ${kept.length}: №${(kept[0] ?? 980_000) - 980_000}–${(kept[kept.length - 1] ?? 980_000) - 980_000}`;
      await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
    }
    await ensureTasks();
    // восемь ежедневных дел с напоминанием: 168 уведомлений на три недели вперёд
    const day = addDaysYmd(today, 1);
    const made = Array.from({ length: 8 }, (_, i) =>
      addTask({ title: `${MARK}: напоминание ${i + 1}`, date: day, time: `${String(9 + i).padStart(2, '0')}:00`, repeat: { freq: 'daily', interval: 1 }, reminders: [0] }),
    ).filter((t) => t !== null);
    assert(made.length === 8, 'задачи не создались');
    const mine = async () =>
      (await LocalNotifications.getPending()).notifications
        .map((n) => (n.extra ?? {}) as Record<string, unknown>)
        .filter((x) => made.some((t) => t.id === x.taskId))
        .map((x) => `${String(x.date)} ${made.findIndex((t) => t.id === x.taskId)}`);
    let got: string[] = [];
    for (let round = 0; round < 2; round++) {
      syncSoon(0);
      for (let i = 0; i < 20 && got.length < 40; i++) {
        await sleep(400);
        got = await mine();
      }
      await sleep(1200);
      got = await mine();
    }
    const total = (await LocalNotifications.getPending()).notifications.length;
    for (const t of made) trashTask(t.id);
    await flushTasks();
    syncSoon(0);
    const near = [1, 2, 3].flatMap((d) => made.map((_, i) => `${addDaysYmd(today, d)} ${i}`));
    const lost = near.filter((k) => !got.includes(k));
    assert(!lost.length, `пропали ближайшие: ${lost.slice(0, 5).join(', ')} (всего стоит ${total}${system})`);
    if (Capacitor.getPlatform() === 'ios') assert(total <= 64, `в очереди ${total}, а iPhone хранит 64`);
    return `в очереди ${total}${system}`;
  }, 60000);

  await check('распознавание речи: плагин отвечает', async () => {
    const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');
    const { available } = await SpeechRecognition.available();
    const perm = await SpeechRecognition.checkPermissions();
    return `доступно: ${available}, разрешение: ${perm?.speechRecognition}`;
  });

  await check('озвучка: список голосов', async () => {
    const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
    const { languages } = await TextToSpeech.getSupportedLanguages();
    return `языков: ${languages.length}`;
  });

  await check('файлы: записать и прочитать', async () => {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const path = 'selftest.txt';
    await Filesystem.writeFile({ path, data: 'привет', directory: Directory.Cache, encoding: Encoding.UTF8 });
    const r = await Filesystem.readFile({ path, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Filesystem.deleteFile({ path, directory: Directory.Cache });
    assert(r.data === 'привет', `прочитали «${String(r.data)}»`);
  });

  await check('поделиться: системное меню доступно', async () => {
    const { Share } = await import('@capacitor/share');
    const { value } = await Share.canShare();
    assert(value, 'меню «Поделиться» недоступно');
  });

  if (Capacitor.getPlatform() === 'ios') {
    await check('будильник: плагин отвечает', async () => {
      const { SmAlarm } = await import('../tasks/alarm');
      const { supported, state } = await SmAlarm.access();
      if (state !== 'granted') return `AlarmKit: ${supported}, разрешение: ${state}`;
      // разрешение есть — поставить настоящий будильник на завтра, увидеть его в системе и снять
      const id = 990001;
      await SmAlarm.sync({ alarms: [{ id, at: Date.now() + 86_400_000, title: MARK, body: '', taskId: '', date: '' }] });
      const there = (await SmAlarm.list()).alarms.some((a) => a.id === id);
      await SmAlarm.cancel({ ids: [id] });
      const left = (await SmAlarm.list()).alarms.some((a) => a.id === id);
      assert(there && !left, `поставлен: ${there}, остался после снятия: ${left}`);
      return `AlarmKit: ${supported}, будильник поставлен и снят`;
    });
  }
  if (Capacitor.getPlatform() === 'android') {
    await check('будильник: плагин отвечает', async () => {
      const { SmAlarm } = await import('../tasks/alarm');
      const { alarms } = await SmAlarm.list();
      const { allowed } = await SmAlarm.fullScreenAllowed();
      return `будильников: ${alarms.length}, на весь экран: ${allowed}`;
    });
  }

  await calendarChecks();

  await screens(seed.docId ?? '');
}

/** Второй запуск после перезапуска: данные первого должны быть на месте */
async function secondRun(seed: Seed) {
  out('phase', { phase: 2 });
  await shot('restart');

  // Машина GitHub с симулятором бывает так занята, что база просыпается полминуты (запуск 51659933119): это не пропажа данных.
  // Ждём её отдельно и пишем сколько — остальные проверки говорят только о том, на месте ли данные
  await check(
    'после перезапуска: база отвечает',
    async () => {
      const t0 = Date.now();
      const { listDocs } = await import('../store/db');
      await listDocs();
      return `за ${((Date.now() - t0) / 1000).toFixed(1)} с`;
    },
    60000,
  );
  await check('после перезапуска: карта', async () => {
    const { loadDoc } = await import('../store/db');
    const d = await loadDoc(seed.docId);
    assert(d && !('locked' in d) && d.sheets[0].root.children.length === 2, 'карты нет или она другая');
  });
  await check('после перезапуска: задача', async () => {
    const { ensureTasks, getTask } = await import('../tasks/store');
    await ensureTasks();
    assert(getTask(seed.taskId), 'задачи нет');
  });
  await check('после перезапуска: заметка', async () => {
    const { ensureNotes, loadNoteBody } = await import('../notes/store');
    await ensureNotes();
    const b = await loadNoteBody(seed.noteId);
    assert(b.blocks.some((x) => x.text === 'Текст самопроверки'), 'текста заметки нет');
  });
  await check('после перезапуска: привычка', async () => {
    const { loadPlanner } = await import('../store/db');
    assert((await loadPlanner()).habits.some((h) => h.id === seed.habitId), 'привычки нет');
  });
  await check('после перезапуска: трата', async () => {
    const { ensureFinance } = await import('../finance/store');
    assert((await ensureFinance()).transactions.some((t) => t.id === seed.txId), 'траты нет');
  });

  await check('после перезапуска: событие в календаре телефона одно', async () => {
    const { syncCalendar } = await import('../tasks/sync');
    const { todayYmd } = await import('../utils/mapTasks');
    await syncCalendar();
    const got = await calendarDays(CAL_TITLE, todayYmd(), 20);
    assert(got.length === 1, `событий: ${got.length}`);
  });

  useApp.getState().go('today');
  await sleep(1500);
  await shot('today-after-restart');
  try {
    localStorage.removeItem(SEED_KEY);
    if (Capacitor.getPlatform() === 'android') localStorage.setItem(KILL_KEY, JSON.stringify({ step: 0, docId: seed.docId, noteId: seed.noteId } satisfies Kill));
  } catch {
    /* следующий запуск снова будет вторым — не страшно */
  }
}

/** Дождаться условия или сдаться */
async function until(cond: () => boolean, msg: string, ms = 12000) {
  for (const t0 = Date.now(); !cond(); await sleep(200)) if (Date.now() - t0 > ms) throw new Error(msg);
}

/** Третий запуск: система закрывает экран посреди работы и у свёрнутого приложения */
async function killRun(k: Kill) {
  const { launch, lowMemory } = await import('../store/session');
  const { useDoc } = await import('../store/docStore');
  const { useNotes, openNote } = await import('../notes/store');
  const next = (step: number, kind: string) => {
    localStorage.setItem(KILL_KEY, JSON.stringify({ ...k, step }));
    out(kind);
  };
  out('phase', { phase: 3, step: k.step, launch });

  if (k.step === 0) {
    // CI остановил открытое приложение, как «Остановить» в настройках телефона
    await check('приложение остановил человек — это не вылет', () => assert(!launch.killed && !launch.quick && !lowMemory(), JSON.stringify(launch)));
    await check('карта открыта перед закрытием экрана', async () => {
      const { openDoc } = await import('../actions');
      await openDoc(k.docId);
      await until(() => useApp.getState().view === 'editor' && useDoc.getState().doc?.id === k.docId && !!document.querySelector('.ed-stage'), 'карта не открылась');
    });
    await shot('before-kill');
    return next(1, 'kill');
  }
  if (k.step === 1) {
    await check('экран закрыла система: приложение вернулось к той же карте', async () => {
      await until(() => useApp.getState().view === 'editor' && useDoc.getState().doc?.id === k.docId && !!document.querySelector('.ed-stage'), `раздел ${useApp.getState().view}, карта ${useDoc.getState().doc?.id ?? 'не открыта'}, запуск ${JSON.stringify(launch)}`);
    });
    await check('экран закрыла система: запуск это заметил', () => assert(launch.killed && launch.lastView === 'editor', JSON.stringify(launch)));
    await check('после нехватки памяти включился лёгкий режим', () => {
      const m = document.documentElement.dataset.motion;
      assert(lowMemory() && m === 'lite', `режим ${m}`);
    });
    await shot('after-kill');
    useApp.getState().go('settings');
    await sleep(2500);
    [...document.querySelectorAll<HTMLElement>('.page *')].find((e) => !e.children.length && e.textContent?.trim() === t('Движение'))?.scrollIntoView({ block: 'center' });
    await shot('after-kill-settings');
    await check('заметка открыта перед тем, как свернуть приложение', async () => {
      useApp.getState().go('notes');
      await openNote(k.noteId);
      await until(() => useNotes.getState().openId === k.noteId, 'заметка не открылась');
    });
    await sleep(1500);
    return next(2, 'kill-hidden');
  }
  await check('экран закрыли у свёрнутого приложения: открыта та же заметка', async () => {
    await until(() => useApp.getState().view === 'notes' && useNotes.getState().openId === k.noteId, `раздел ${useApp.getState().view}, заметка ${useNotes.getState().openId ?? 'не открыта'}, запуск ${JSON.stringify(launch)}`);
  });
  await check('свёрнутое приложение закрыли — это не вылет', () => assert(!launch.killed, JSON.stringify(launch)));
  await shot('after-kill-hidden');
  localStorage.removeItem(KILL_KEY);
}

export async function runSelfTest() {
  watchErrors();
  // приложение должно успеть загрузиться, как у пользователя
  await sleep(4000);
  pass = 0;
  fail = 0;
  errors = [];
  let seed: Seed | null = null;
  try {
    seed = JSON.parse(localStorage.getItem(SEED_KEY) ?? 'null');
  } catch {
    seed = null;
  }
  let kill: Kill | null = null;
  try {
    kill = JSON.parse(localStorage.getItem(KILL_KEY) ?? 'null');
  } catch {
    kill = null;
  }
  const phase = kill ? 3 : seed ? 2 : 1;
  try {
    if (kill) {
      await killRun(kill);
      // дальше экран закроет CI — продолжим в новом
      if (localStorage.getItem(KILL_KEY)) return;
    } else if (seed) await secondRun(seed);
    else await firstRun();
  } catch (e) {
    fail++;
    out('fail', { name: 'самопроверка', message: e instanceof Error ? e.message : String(e) });
  }
  out('done', { phase, pass, fail });
}
