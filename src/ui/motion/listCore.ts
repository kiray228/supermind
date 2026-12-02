/** Движение списков: чистый расчёт (без DOM — проверяется тестами) */

export interface Box {
  top: number;
  height: number;
}

/** Соседние строки появляются и исчезают одним полотном: место каждой в нём и общая высота */
export function runs<T extends Box>(items: T[], adjacent: (a: T, b: T) => boolean): { item: T; offset: number; total: number }[] {
  const out: { item: T; offset: number; total: number }[] = [];
  for (let i = 0; i < items.length; ) {
    let j = i + 1;
    while (j < items.length && adjacent(items[j - 1], items[j])) j++;
    const first = items[i];
    const last = items[j - 1];
    const total = last.top + last.height - first.top;
    for (; i < j; i++) out.push({ item: items[i], offset: items[i].top - first.top, total });
  }
  return out;
}

/** Сколько низа строки закрыто, когда от полотна видна доля p (его край — верх соседа, который едет навстречу) */
export const hiddenPart = (height: number, offset: number, total: number, p: number) =>
  Math.max(0, Math.min(height, height - (total * p - offset)));

/** Сдвиг самого элемента: то, чего не хватает до прежнего места сверх сдвига родителя, который едет вместе с ним */
export const ownShift = (was: number, now: number, parentShift: number) => was - now - parentShift;
