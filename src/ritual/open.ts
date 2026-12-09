/** Открыть ритуал дня извне (уведомление утреннего брифинга): запрос ждёт, пока «Сегодня» его заберёт */
import type { RitualPart } from './model';

let pending: RitualPart | null = null;

export function requestRitual(part: RitualPart) {
  pending = part;
  window.dispatchEvent(new Event('sm-ritual-open'));
}

/** Забрать запрос (один раз) */
export function takeRitualRequest(): RitualPart | null {
  const p = pending;
  pending = null;
  return p;
}
