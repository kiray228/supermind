/**
 * Старое имя окна «когда»: теперь это WhenSheet (инструмент: табло, ряд дней, док, страницы).
 * Оставлено для старых вызовов; новые — сразу на WhenSheet (там же «что менял человек» для массовой правки).
 */
import type { When } from '../when';
import { WhenSheet } from './when/WhenSheet';

export type { When };

export function DatePicker({ value, onDone, onClose, start }: { value: Partial<When>; onDone: (v: When) => void; onClose: () => void; start?: 'date' | 'time' }) {
  return <WhenSheet value={value} onDone={(next) => onDone(next)} onClose={onClose} start={start} />;
}
