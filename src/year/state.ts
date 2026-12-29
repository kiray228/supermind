/** «План на год»: чтение и запись — черновик, вид картинки, приглашение. Отдельно от store.ts: это есть на первом экране */
import { toast } from '../store/appStore';
import { goalsData, setGoalsPrefs } from '../goals/store';
import { t } from '../i18n/index';
import { planOf, yearKey, type YearLook, type YearPlan } from './plan';

const EMPTY: YearPlan = { items: [], word: '' };

export const planNow = (year: number): YearPlan | null => planOf(goalsData(), year);

/** Записать черновик, правку вида картинки или «не приглашать» */
export function patchPlan(year: number, patch: Partial<YearPlan>) {
  const next: YearPlan = { ...EMPTY, ...planNow(year), ...patch };
  for (const k of Object.keys(next) as (keyof YearPlan)[]) if (next[k] === undefined) delete next[k];
  setGoalsPrefs({ [yearKey(year)]: next });
}

export const saveLook = (year: number, look: YearLook) => patchPlan(year, { look });

/** Крестик на «Сегодня»: в этом сезоне больше не приглашаем — на всех устройствах */
export function dismissInvite(year: number) {
  patchPlan(year, { off: true });
  toast(t('Спрятали. «План на {y}» остался в «Целях»', { y: year }), { label: t('Вернуть'), run: () => patchPlan(year, { off: undefined }) });
}
