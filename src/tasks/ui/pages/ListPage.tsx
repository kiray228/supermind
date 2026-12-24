/**
 * Страница «Куда» (быстрый ввод, окно задачи): плитки списков в 2 колонки — цвет списка, название, сколько в нём
 * незакрытых дел. Последняя плитка — «+ Новый список» (имя спрашивает askText, новый список сразу выбран).
 * value не задан — «Входящие». У выбранного списка есть разделы — под плитками можно выбрать раздел.
 */
import { useMemo, type ReactNode } from 'react';
import { t } from '../../../i18n/index';
import { askText } from '../../../ui/dialogs';
import { primeKeyboard } from '../../../ui/keyboard';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { Tiles } from '../../../ui/kit/Tiles';
import type { ID } from '../../../types';
import { INBOX, type TaskItem, type TaskList } from '../../model';
import { sectionsOf } from '../../sections';
import { addList, useTasks } from '../../store';
import { listCounts } from './pageCore';
import './pages.css';

const NO_LISTS: TaskList[] = [];
const NO_TASKS: TaskItem[] = [];

export function ListPage({ value, onChange, section, onSection, extra }: {
  value?: ID;
  onChange(id: ID): void;
  section?: ID;
  /** null — без раздела */
  onSection(id: ID | null): void;
  /** под плитками (быстрый ввод: «И в карту…») */
  extra?: ReactNode;
}) {
  const lists = useTasks((s) => s.data?.lists ?? NO_LISTS);
  const tasks = useTasks((s) => s.data?.tasks ?? NO_TASKS);
  const counts = useMemo(() => listCounts(tasks), [tasks]);
  const items = useMemo(
    () =>
      [...lists]
        .sort((a, b) => (a.id === INBOX ? -1 : b.id === INBOX ? 1 : a.order - b.order))
        .map((l) => ({ id: l.id, label: l.id === INBOX ? t('Входящие') : l.name, count: counts.get(l.id) ?? 0, color: l.color })),
    [lists, counts],
  );

  const sections = useMemo(() => sectionsOf(lists.find((l) => l.id === (value ?? INBOX))), [lists, value]);
  const inSection = sections.find((s) => s.id === section)?.id;

  const add = async () => {
    const name = (await askText(t('Новый список'), { placeholder: t('Название списка') }))?.trim();
    if (!name) return;
    const l = addList(name);
    if (l) onChange(l.id);
  };

  return (
    <div className="kt-pg-list">
      <Tiles
        label={t('Список')}
        items={items}
        value={value ?? INBOX}
        onChange={onChange}
        onAdd={() => {
          // iPhone: клавиатуру для имени можно поднять только прямо в касании
          primeKeyboard();
          void add();
        }}
        addLabel={t('Новый список')}
      />
      {sections.length > 0 && (
        <div className="kt-pg-sections">
          <div className="kt-pg-label">{t('Раздел')}</div>
          <ChipRow label={t('Раздел')}>
            <Chip selected={!inSection} onClick={() => onSection(null)}>
              {t('Без раздела')}
            </Chip>
            {sections.map((s) => (
              <Chip key={s.id} selected={s.id === inSection} onClick={() => onSection(s.id)}>
                {s.name}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}
      {extra}
    </div>
  );
}
