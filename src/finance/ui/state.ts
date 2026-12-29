import { create } from 'zustand';
import type { Transaction, TxType } from '../model';
import type { TxDraft } from '../store';

export type FinTab = 'overview' | 'ops' | 'budget' | 'debts' | 'analytics' | 'more';
export type OpsPeriod = 'all' | 'month' | 'prev' | 'year' | 'custom';

export interface OpsFilter {
  q: string;
  type: 'all' | TxType;
  accountId: string;
  categoryId: string;
  period: OpsPeriod;
  from: string;
  to: string;
}

export const DEFAULT_FILTER: OpsFilter = { q: '', type: 'all', accountId: '', categoryId: '', period: 'all', from: '', to: '' };

interface FinUi {
  tab: FinTab;
  /** окно операции: tx — правка, preset — новая с заполненными полями */
  sheet: { tx?: Transaction; preset?: Partial<TxDraft> } | null;
  filter: OpsFilter;
  /** раздел внутри «Ещё» */
  more: string;
  /** сразу открыть окно нового регулярного платежа или дохода («Добавить зарплату» из прогноза) */
  sub: 'expense' | 'income' | null;
  /** окно долга: id — открыть карточку, kind — новый долг */
  debt: { id?: string; kind?: 'owe' | 'lent'; edit?: boolean } | null;
  /** «Бюджет»: какой семейный открыт ('' — свой) */
  family: string;
}

/** вкладка больше не запоминается между запусками: «Финансы» всегда открываются с «Обзора» (там кольцо) */
const OLD_TAB_KEY = 'sm-fin-tab';
/** открыт ли сейчас раздел и не выбрал ли кто-то вкладку, пока он закрыт (showOps/openMore из других разделов) */
let shown = false;
let chosen = false;

export const useFinUi = create<FinUi>(() => ({ tab: 'overview', sheet: null, filter: DEFAULT_FILTER, more: '', sub: null, debt: null, family: '' }));

export function setFinTab(tab: FinTab) {
  if (!shown) chosen = true;
  useFinUi.setState({ tab, ...(tab === 'more' ? { more: '' } : {}) });
}

/** Вход в раздел: «Обзор», если другой код сам не выбрал вкладку (showOps/openMore/…). Возвращает «выход» — для эффекта */
export function enterFinance(): () => void {
  try {
    localStorage.removeItem(OLD_TAB_KEY);
  } catch {
    /* не страшно */
  }
  shown = true;
  if (!chosen) useFinUi.setState({ tab: 'overview', more: '' });
  chosen = false;
  return () => {
    shown = false;
  };
}

export function openTxSheet(opts: { tx?: Transaction; preset?: Partial<TxDraft> } = {}) {
  useFinUi.setState({ sheet: opts });
}
export function closeTxSheet() {
  useFinUi.setState({ sheet: null });
}

/** Перейти к операциям с фильтром */
export function showOps(patch: Partial<OpsFilter>) {
  useFinUi.setState({ filter: { ...DEFAULT_FILTER, ...patch } });
  setFinTab('ops');
}

export function setFilter(patch: Partial<OpsFilter>) {
  useFinUi.setState((s) => ({ filter: { ...s.filter, ...patch } }));
}

export function openMore(section: string) {
  setFinTab('more');
  useFinUi.setState({ more: section });
}

/** «Подписки и регулярные платежи» с открытым окном нового платежа или дохода */
export function openSub(kind: 'expense' | 'income') {
  openMore('subs');
  useFinUi.setState({ sub: kind });
}

/** Долги: новый (kind) или карточка существующего (id) */
export function openDebt(opts: { id?: string; kind?: 'owe' | 'lent'; edit?: boolean }) {
  useFinUi.setState({ debt: opts });
}
export function closeDebt() {
  useFinUi.setState({ debt: null });
}
