/**
 * Пункт меню открывает следующее меню в том же состоянии («Экспорт…», «Уровни…»). Тот же щелчок закрывает старое
 * меню — его onClose не должен стереть новое, а новое должно появиться заново, а не подменить пункты в уходящем:
 *   {menu && <ContextMenu key={menuKey(menu)} menu={menu} onClose={() => setMenu(closeIf(menu))} />}
 */

/** Закрыть, только если на экране всё ещё это меню (для setState) */
export const closeIf =
  <T>(mine: T) =>
  (cur: T | null): T | null =>
    cur === mine ? null : cur;

const keys = new WeakMap<object, number>();
let last = 0;

/** Свой key у каждого меню: следующее монтируется заново — вход, место, лист на телефоне */
export function menuKey(menu: object): number {
  let k = keys.get(menu);
  if (k === undefined) keys.set(menu, (k = ++last));
  return k;
}
