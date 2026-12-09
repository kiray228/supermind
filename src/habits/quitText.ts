/**
 * Привычки «бросить»: тексты и основная валюта (без компонентов — их отрисовка в quitUi.tsx).
 */
import { useEffect } from 'react';
import { ensureFinance, useFinance } from '../finance/store';
import { fmtMoney } from '../finance/model';
import { fmtDate } from '../i18n/dates';
import { t, tn } from '../i18n/index';
import { fromYmd } from '../utils/mapTasks';
import type { QuitStats } from './quit';

/** Основная валюта финансов; пока финансы не загрузились (или их нет) — null: тогда показываем без денег */
export function useMainCurrency(on: boolean): string | null {
  const cur = useFinance((s) => s.data?.prefs.mainCurrency ?? null);
  useEffect(() => {
    if (on && !cur) void ensureFinance().catch(() => undefined);
  }, [on, cur]);
  return cur;
}

/** «12 дней без» */
export const quitDaysText = (n: number) => t('{n} {days} без', { n, days: tn(n, 'день', 'дня', 'дней') });

/** «до 30 дней — 18» */
export const quitNextText = (s: QuitStats) => t('до {at} {days} — {left}', { at: s.next.at, days: tn(s.next.at, 'дня', 'дней', 'дней'), left: s.next.left });

/** Мелкие подписи: рекорд, следующая веха, сэкономлено */
export function quitMeta(s: QuitStats, cur: string | null): string[] {
  const out: string[] = [];
  if (s.record > s.days) out.push(t('рекорд {n}', { n: s.record }));
  out.push(quitNextText(s));
  if (s.saved && cur) out.push(t('сэкономлено ≈ {amount}', { amount: fmtMoney(s.saved, cur) }));
  return out;
}

/** «1 ноября» / «1 ноября 2025 г.» */
export function dayLong(ymd: string): string {
  const d = fromYmd(ymd);
  return fmtDate(d, { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
