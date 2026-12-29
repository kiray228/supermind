/** Открыть семейный бюджет: «Финансы» → «Бюджет» → «Семейный» */
import { useApp } from '../store/appStore';
import { setFinTab, useFinUi } from '../finance/ui/state';

export function openFamily(id: string) {
  setFinTab('budget');
  useFinUi.setState({ family: id });
  useApp.getState().go('finance');
}
