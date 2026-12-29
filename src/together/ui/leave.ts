/** Выйти из общего или закрыть его для всех — вопрос с понятными последствиями */
import { askChoice, confirmDialog } from '../../ui/dialogs';
import { quoted, t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import { endSpace } from '../sync';

/** Список: владелец закрывает для всех, остальные выходят. true — доступ закончился */
export async function leaveList(space: { id: string; owner: boolean }, listName: string): Promise<boolean> {
  const name = quoted(listName);
  if (space.owner) {
    if (!(await confirmDialog(t('Закрыть общий доступ к списку {name}?', { name }), t('Список останется у вас, а у остальных участников — их личные копии. Правки больше не будут общими.'), { okText: t('Закрыть доступ'), danger: true }))) return false;
    await endSpace(space.id, true);
    toast(t('Общий доступ закрыт'));
    return true;
  }
  const v = await askChoice(t('Выйти из списка {name}?', { name }), t('Остальные продолжат без вас. Задачи можно оставить себе — это будет ваша личная копия.'), [
    { id: 'keep', label: t('Оставить себе копию'), primary: true },
    { id: 'drop', label: t('Убрать список'), danger: true },
  ]);
  if (!v) return false;
  await endSpace(space.id, v === 'keep');
  toast(t('Вы вышли из списка {name}', { name }));
  return true;
}

export async function leaveBudget(space: { id: string; owner: boolean }): Promise<boolean> {
  const ok = space.owner
    ? await confirmDialog(t('Закрыть семейный бюджет?'), t('Он закроется для всех, и общая история пропадёт. Операции каждого останутся в его «Финансах».'), { okText: t('Закрыть бюджет'), danger: true })
    : await confirmDialog(t('Выйти из семейного бюджета?'), t('Ваши отмеченные расходы останутся в общей истории, а все ваши операции — у вас.'), { okText: t('Выйти'), danger: true });
  if (!ok) return false;
  await endSpace(space.id, true);
  toast(space.owner ? t('Семейный бюджет закрыт') : t('Вы вышли из семейного бюджета'));
  return true;
}
