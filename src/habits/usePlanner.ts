/** Ежедневник для чтения: перечитывается после любой отметки, правки в другом разделе и синхронизации */
import { useEffect, useState } from 'react';
import type { PlannerData } from '../types';
import { loadPlanner } from '../store/db';

/** null — ещё не прочитан */
export function usePlannerLive(): PlannerData | null {
  const [data, setData] = useState<PlannerData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void loadPlanner()
        .then((p) => alive && setData({ ...p, days: p.days ?? {}, habits: p.habits ?? [] }))
        .catch(() => alive && setData((d) => d ?? { days: {}, habits: [] }));
    load();
    window.addEventListener('sm-planner-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('sm-planner-changed', load);
    };
  }, []);
  return data;
}
