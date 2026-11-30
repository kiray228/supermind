/**
 * Дела по дням для «Сегодня»: те же записи, что в календаре (повторы в будущих днях, дела из карт,
 * события телефона, сроки целей). Привычки не берём — у них свой блок. Собирает buildItems календаря.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTasks } from '../../tasks/store';
import { phoneEvents } from '../../tasks/sync';
import type { PhoneEvent } from '../../tasks/sync';
import { addDaysYmd, collectMapTasks, fromYmd } from '../../utils/mapTasks';
import type { MapTask } from '../../utils/mapTasks';
import { loadAllDocs } from '../../store/db';
import type { GoalDue, GoalsData } from '../../goals/model';
import { buildItems } from '../Calendar';
import type { ByDay } from '../Calendar';

type GoalsDueFn = (data: GoalsData, from: string, to: string) => GoalDue[];
const NO_NOTES = new Map<string, string>();

export function useDayItems(from: string, to: string, today: string, now: number): ByDay {
  const data = useTasks((s) => s.data);
  const [maps, setMaps] = useState<MapTask[]>([]);
  const [events, setEvents] = useState<PhoneEvent[]>([]);
  const [goalsSrc, setGoalsSrc] = useState<{ data: GoalsData | null; due: GoalsDueFn } | null>(null);
  const showPhone = data?.prefs.showPhoneEvents;

  // карты и цели — один раз, не мешая первой отрисовке
  useEffect(() => {
    let alive = true;
    let unsub: (() => void) | undefined;
    const timer = setTimeout(() => {
      loadAllDocs()
        .then((docs) => alive && setMaps(collectMapTasks(docs)))
        .catch(() => undefined);
      import('../../goals/store')
        .then(async (m) => {
          const d = await m.ensureGoals();
          if (!alive) return;
          setGoalsSrc({ data: d, due: m.goalsDueBetween });
          unsub = m.useGoals.subscribe((st) => setGoalsSrc({ data: st.data, due: m.goalsDueBetween }));
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
      unsub?.();
    };
  }, []);

  // события телефона за видимый период
  useEffect(() => {
    let alive = true;
    phoneEvents(fromYmd(from).getTime(), fromYmd(addDaysYmd(to, 1)).getTime())
      .then((e) => alive && setEvents(e))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [from, to, showPhone]);

  const goals = useMemo(() => (goalsSrc?.data ? goalsSrc.due(goalsSrc.data, from, to) : []), [goalsSrc, from, to]);
  return useMemo(() => {
    if (!data) return {};
    const by = buildItems(data, maps, events, from, to, today, now, null, goals, NO_NOTES);
    // без привычек: их показывает отдельный блок
    for (const k of Object.keys(by)) by[k] = by[k].filter((it) => it.kind !== 'habit');
    return by;
  }, [data, maps, events, from, to, today, now, goals]);
}
