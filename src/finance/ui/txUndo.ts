/**
 * Удаление и правка операции без вопроса — с тостом «Вернуть» (wave3: удаление — сразу, вернуть — из тоста).
 * Вернуть = положить прежнюю версию целиком (и снять отметку удаления для синхронизации).
 */
import { toast } from '../../store/appStore';
import { t } from '../../i18n/index';
import { deleteTransaction, mutateFinance, removeTransactions } from '../store';
import type { Transaction } from '../model';

/** Положить операцию как была: заменить нынешнюю версию или добавить удалённую */
export function restoreTx(tx: Transaction) {
  const x = structuredClone(tx);
  mutateFinance((d) => {
    const i = d.transactions.findIndex((y) => y.id === x.id);
    const v = { ...x, updatedAt: Date.now() };
    if (i >= 0) d.transactions[i] = v;
    else d.transactions.push(v);
    if (d.gone?.[x.id]) delete d.gone[x.id];
  });
}

/** Удалить операцию сразу; «Вернуть» в тосте кладёт её обратно */
export function removeTx(tx: Transaction) {
  const copy = structuredClone(tx);
  deleteTransaction(tx.id, false);
  toast(t('Операция удалена'), { label: t('Вернуть'), run: () => restoreTx(copy) });
}

/** После правки: «Вернуть» кладёт прежнюю версию и убирает части, которые отделили при этой правке */
export function editedToast(prev: Transaction, made: string[] = []) {
  const copy = structuredClone(prev);
  toast(t('Операция изменена'), {
    label: t('Вернуть'),
    run: () => {
      if (made.length) removeTransactions(made);
      restoreTx(copy);
    },
  });
}
