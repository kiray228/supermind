/**
 * Вернуться туда, где человек был, если приложение закрыла система (Android выгружает свёрнутые и тяжёлые приложения)
 * или страницу перезагрузили: открытая карта, заметка, цель, окно задачи. Сам раздел помнит appStore (sm-view).
 */
import { useApp } from './appStore';
import { useDoc } from './docStore';
import { useTasks } from '../tasks/store';
import { launch, setPlace, startSession } from './session';

/** Приложение открыли ссылкой или напоминанием — показать то, за чем пришли, а не прошлое место */
const aimed = () => /[#?&](map|sso|sso_error|task|sm|share-\w+)=/.test(location.search + location.hash);

let subs = { notes: false, goals: false };
/** Заметки и цели живут в своих модулях: следим за ними, только когда их раздел открыт (модуль уже загружен) */
function watchSection(view: string) {
  if (view === 'notes' && !subs.notes) {
    subs = { ...subs, notes: true };
    void import('../notes/store')
      .then(({ useNotes }) => {
        const put = () => setPlace({ note: useNotes.getState().openId ?? undefined });
        useNotes.subscribe((s, p) => s.openId !== p.openId && put());
        put();
      })
      .catch(() => void (subs = { ...subs, notes: false }));
  }
  if (view === 'goals' && !subs.goals) {
    subs = { ...subs, goals: true };
    void import('../goals/store')
      .then(({ useGoals }) => {
        const put = () => setPlace({ goal: useGoals.getState().openGoalId ?? undefined });
        useGoals.subscribe((s, p) => s.openGoalId !== p.openGoalId && put());
        put();
      })
      .catch(() => void (subs = { ...subs, goals: false }));
  }
}

async function restore() {
  const p = launch.place;
  if (!p || aimed()) return;
  const app = useApp.getState();
  if (p.doc) {
    const [{ loadDoc }, { openDoc }] = await Promise.all([import('./db'), import('../actions')]);
    const raw = await loadDoc(p.doc);
    // карта с паролем сама не открывается: вопрос о пароле на пустом экране только пугает
    if (raw && !('locked' in raw) && useApp.getState().view === app.view) await openDoc(p.doc);
  } else if (p.note && app.view === 'notes') {
    const { ensureNotes, openNote } = await import('../notes/store');
    const d = await ensureNotes();
    if (d.notes.some((n) => n.id === p.note && !n.trashed)) await openNote(p.note);
  } else if (p.goal && app.view === 'goals') {
    const [{ ensureGoals, openGoal }, { whenShown }] = await Promise.all([import('../goals/store'), import('../search/sources')]);
    const d = await ensureGoals();
    if (d.goals.some((g) => g.id === p.goal)) whenShown('.gl-page', () => openGoal(p.goal!));
  }
  if (p.task) {
    const { ensureTasks, openTask } = await import('../tasks/store');
    const d = await ensureTasks();
    if (d.tasks.some((t) => t.id === p.task)) openTask(p.task);
  }
}

let started = false;
/** Один раз при запуске: вернуть место и дальше запоминать его */
export function initPlace() {
  if (started) return;
  started = true;
  startSession();
  const app = useApp.getState();
  setPlace({ view: app.view });
  watchSection(app.view);
  useApp.subscribe((s, p) => {
    if (s.view === p.view) return;
    setPlace({ view: s.view });
    watchSection(s.view);
  });
  useDoc.subscribe((s, p) => {
    // чужая карта по ссылке своего места не имеет: она открывается только по ссылке
    const cur = s.shared ? undefined : s.doc?.id;
    if (cur !== (p.shared ? undefined : p.doc?.id)) setPlace({ doc: cur });
  });
  useTasks.subscribe((s, p) => s.openTaskId !== p.openTaskId && setPlace({ task: s.openTaskId ?? undefined }));
  void restore().catch(() => {});
}
