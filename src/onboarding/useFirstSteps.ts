/** «Первые шаги» на «Сегодня»: новичок ли человек и что показывать в карточке */
import { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../finance/store';
import { useGoals } from '../goals/store';
import { openSection } from '../nav/store';
import { useNotes } from '../notes/store';
import { isNative } from '../platform';
import { toast, useApp } from '../store/appStore';
import { useTasks, openQuickAdd } from '../tasks/store';
import { pushSupported } from '../store/push';
import { ensureProgressSources, useProgressExtra } from '../progress/hooks';
import { createThing } from '../ui/createActions';
import { todayYmd } from '../utils/mapTasks';
import { checklistHidden, firstSteps, hasHistory, hideChecklist, newcomerWindow, type Step } from './checklist';
import { askNotify, notificationsAllowed, notificationsReady } from './notify';
import { readPicks } from './picks';
import { showOnToday } from './reveal';
import { ONBOARDED_EVENT } from './state';
import { t } from '../i18n/index';
import { openSettings } from '../settings/nav';

const readWindow = () => ({ open: newcomerWindow(), hidden: checklistHidden(), picks: readPicks() });

export interface FirstStepsCardData {
  steps: Step[];
  done: number;
  dismiss: () => void;
  pick: (s: Step) => Promise<void>;
}

/** Каждый шаг сразу открывает то, где его делают: окно задачи, траты, цели, готовые привычки */
const RUN: Record<Exclude<Step['act'], 'notify'>, () => void> = {
  task: () => openQuickAdd({ hintDate: todayYmd() }),
  'habit-new': () => openSection('habits', 'library'),
  // привычка на сегодня стоит тут же, ниже; не на сегодня — в разделе
  'habit-mark': () => (document.querySelector('.td-page .td-habits') ? showOnToday('.td-habits') : useApp.getState().go('habits')),
  map: () => void createThing('map'),
  expense: () => void createThing('expense'),
  goal: () => void createThing('goal'),
  note: () => void createThing('note'),
};

/**
 * newcomer — первые дни и записей ещё мало; card — null, если карточка скрыта, пройдена или не нужна.
 * settled — уже известно, что карточки нет и сама она не появится (данные загружены): можно звать к чему-то ещё.
 */
export function useFirstSteps(): { newcomer: boolean; card: FirstStepsCardData | null; settled: boolean } {
  const [win, setWin] = useState(readWindow);
  const [notify, setNotify] = useState<boolean | null>(null);
  const tasks = useTasks((s) => s.data);
  const finance = useFinance((s) => s.data);
  const goals = useGoals((s) => s.data);
  const notes = useNotes((s) => s.data);
  const planner = useProgressExtra((s) => s.planner);
  const docs = useProgressExtra((s) => s.docs);

  // «Сегодня» открыто уже под окном знакомства — узнать, что оно закончилось
  useEffect(() => {
    const on = () => {
      setWin(readWindow());
      // разрешение могли дать только что, на последнем экране знакомства
      void notificationsAllowed().then(setNotify, () => undefined);
    };
    window.addEventListener(ONBOARDED_EVENT, on);
    return () => window.removeEventListener(ONBOARDED_EVENT, on);
  }, []);

  useEffect(() => {
    if (!win.open) return;
    ensureProgressSources();
    let alive = true;
    void notificationsReady()
      .catch(() => false)
      .then((v) => alive && setNotify(v));
    return () => {
      alive = false;
    };
  }, [win.open]);

  const ready = win.open && !!tasks && !!planner && !!docs && !!finance && !!goals && !!notes;
  const newcomer = useMemo(() => ready && !hasHistory({ tasks, planner, docs, finance, goals, notes }), [ready, tasks, planner, docs, finance, goals, notes]);
  const steps = useMemo(
    () => (newcomer ? firstSteps({ tasks, planner, docs, finance, goals, notes, notifications: !!notify, picks: win.picks }) : []),
    [newcomer, tasks, planner, docs, finance, goals, notes, notify, win.picks],
  );
  const done = steps.filter((s) => s.done).length;

  const pick = async (s: Step) => {
    if (s.act !== 'notify') return RUN[s.act]();
    // iPhone в Safari (не с экрана «Домой») — в настройках подсказка, как включить
    if (!isNative() && !pushSupported()) return openSettings('day');
    if ((await askNotify()) === 'denied') toast(t('Уведомления запрещены — разрешите их в настройках телефона'));
    setNotify(await notificationsAllowed());
  };
  const dismiss = () => {
    hideChecklist();
    setWin((w) => ({ ...w, hidden: true }));
  };

  // разрешение на уведомления ещё проверяется — не мигать карточкой
  const show = newcomer && !win.hidden && notify !== null && done < steps.length;
  const settled = !win.open || (ready && (!newcomer || win.hidden || (notify !== null && done >= steps.length)));
  return { newcomer, card: show ? { steps, done, dismiss, pick } : null, settled };
}
