/** Окно задачи общего списка: «Кто делает» и кто добавил, изменил и выполнил */
import { UserCircle } from '@phosphor-icons/react';
import { Chip } from '../../ui/kit/Chip';
import { t } from '../../i18n/index';
import type { TaskItem } from '../../tasks/model';
import { personName, useTogether } from '../sync';
import { Avatar, here, realName } from './people';
import './together.css';

/** Чип в ряду «Крайний срок · Помидоры». Один в списке — выбирать не из кого */
export function WhoChip({ task, spaceId, open, onOpen, onClear }: { task: TaskItem; spaceId: string; open: boolean; onOpen: () => void; onClear: () => void }) {
  const s = useTogether((x) => x.spaces[spaceId]);
  if (!s || (here(s).length < 2 && !task.assignee)) return null;
  const id = task.assignee;
  const who = personName(s, id);
  return (
    <Chip
      kind={id ? 'value' : 'suggest'}
      selected={open}
      icon={id ? <Avatar id={id} name={realName(s, id) || who} size={22} of={s} /> : <UserCircle aria-hidden="true" />}
      onClick={onOpen}
      onClear={id ? onClear : undefined}
      clearLabel={t('Делает любой')}
    >
      {who || t('Кто делает')}
    </Chip>
  );
}

export function WhoPage({ task, spaceId, onPick }: { task: TaskItem; spaceId: string; onPick: (id: string | undefined) => void }) {
  const s = useTogether((x) => x.spaces[spaceId]);
  if (!s) return null;
  return (
    <div className="tg-who" role="group" aria-label={t('Кто делает')}>
      <Chip selected={!task.assignee} onClick={() => onPick(undefined)}>
        {t('Любой')}
      </Chip>
      {here(s).map((p) => (
        <Chip key={p.id} selected={task.assignee === p.id} icon={<Avatar id={p.id} name={p.name} size={22} of={s} />} onClick={() => onPick(p.id)}>
          {personName(s, p.id)}
        </Chip>
      ))}
    </div>
  );
}

/** Продолжение строки «Создано …»: кто добавил, кто выполнил, кто менял последним */
export function TaskPeople({ task, spaceId }: { task: TaskItem; spaceId: string }) {
  const s = useTogether((x) => x.spaces[spaceId]);
  const it = s?.items[task.id];
  if (!s || !it || here(s).length < 2) return null;
  const by = task.done ? (task.doneBy ?? s.people.find((p) => p.id === useTogether.getState().me)?.id) : undefined;
  return (
    <>
      {it.author && t(' · кто добавил: {name}', { name: personName(s, it.author) })}
      {by && t(' · кто выполнил: {name}', { name: personName(s, by) })}
      {!by && it.editor && it.editor !== it.author && t(' · последняя правка: {name}', { name: personName(s, it.editor) })}
    </>
  );
}
