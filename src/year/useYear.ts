/** Когда звать к «Плану на год» на «Сегодня» */
import { useEffect } from 'react';
import { ensureGoals, useGoals } from '../goals/store';
import { inSeason, invites, isDraft, planOf, planYear } from './plan';

export interface YearInvite {
  year: number;
  draft: boolean;
}

/**
 * Приглашение, если сезон, план не сделан и крестик не нажат. ready — «Сегодня» уже знает, что показывает само:
 * новичку с карточкой «Первые шаги» второе приглашение ни к чему.
 */
export function useYearInvite(today: string, ready: boolean): YearInvite | null {
  const data = useGoals((s) => s.data);
  const season = inSeason(today);
  useEffect(() => {
    if (season) void ensureGoals().catch(() => undefined);
  }, [season]);
  if (!season || !ready || !data) return null;
  const year = planYear(today);
  const p = planOf(data, year);
  return invites(p, today) ? { year, draft: isDraft(p) } : null;
}
