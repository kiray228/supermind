/**
 * Страница «Теги» (быстрый ввод, окно задачи): чипы 44 из всех тегов задач, выбранные подсвечены на месте
 * (ряд не перестраивается под пальцем), касание включает и выключает тег. «+ Новый тег» спрашивает имя (askText).
 */
import { useMemo } from 'react';
import { Plus } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { askText } from '../../../ui/dialogs';
import { primeKeyboard } from '../../../ui/keyboard';
import { Chip } from '../../../ui/kit/Chip';
import { allTags, useTasks } from '../../store';
import { cleanTag } from './pageCore';
import './pages.css';

export function TagsPage({ value, onChange }: { value: string[]; onChange(tags: string[]): void }) {
  const data = useTasks((s) => s.data);
  const known = useMemo(() => (data ? allTags(data) : []), [data]);
  // выбранные, которых ещё нет ни у одной задачи (только что добавили), — в конце
  const all = useMemo(() => [...known, ...value.filter((g) => !known.includes(g))], [known, value]);

  const flip = (g: string) => onChange(value.includes(g) ? value.filter((x) => x !== g) : [...value, g]);
  const add = async () => {
    const name = cleanTag((await askText(t('Новый тег'), { placeholder: t('Например, дом') })) ?? '');
    if (name && !value.includes(name)) onChange([...value, name]);
  };

  return (
    <div className="kt-pg-tags" role="group" aria-label={t('Теги')}>
      {all.map((g) => (
        <Chip key={g} selected={value.includes(g)} onClick={() => flip(g)}>
          #{g}
        </Chip>
      ))}
      <Chip
        icon={<Plus weight="bold" />}
        onClick={() => {
          // iPhone: клавиатуру для имени можно поднять только прямо в касании
          primeKeyboard();
          void add();
        }}
      >
        {t('Новый тег')}
      </Chip>
      {!all.length && <p className="kt-pg-empty">{t('Тегов пока нет. Добавьте первый — или напишите #тег прямо в названии.')}</p>}
    </div>
  );
}
