/** Группы разделов: боковая панель компьютера и лист «Все разделы». Чистые данные — проверяются тестами */
import type { TabBlock } from '../store/phoneNav';
import { t } from '../i18n/index';

export interface NavGroup {
  id: 'day' | 'mind' | 'life';
  label: string;
  items: TabBlock[];
}

export const NAV_GROUPS: NavGroup[] = [
  { id: 'day', label: t('День@@nav'), items: ['today', 'tasks', 'calendar', 'board', 'habits', 'focus'] },
  { id: 'mind', label: t('Мысли'), items: ['home', 'notes', 'assistant'] },
  { id: 'life', label: t('Жизнь'), items: ['goals', 'finance', 'health', 'progress'] },
];
