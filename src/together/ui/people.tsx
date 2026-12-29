/** Люди в общем: кружок с буквами имени и стопка таких кружков (кто в списке) */
import type { CSSProperties } from 'react';
import { UserPlus } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { hueOf, initials, type Space } from '../core';
import { personName, useTogether } from '../sync';
import './together.css';

export function Avatar({ id, name, size = 28, title, of }: { id: string; name: string; size?: number; title?: string; /** чей список: цвета в нём не повторяются */ of?: Space }) {
  return (
    <span className="tg-ava" style={{ '--h': hueOf(id, of?.people), '--s': `${size}px` } as CSSProperties} title={title} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {initials(name)}
    </span>
  );
}

/** Настоящее имя (для букв кружка), а не «Вы» */
export const realName = (s: Space | undefined, id: string) => s?.people.find((p) => p.id === id)?.name ?? '';

export const here = (s: Space | undefined) => (s?.people ?? []).filter((p) => !p.left);

/** Кнопка в шапке: кто в общем списке; у обычного списка — «Пригласить» */
export function PeopleButton({ spaceId, onClick }: { spaceId?: string; onClick: () => void }) {
  const s = useTogether((x) => (spaceId ? x.spaces[spaceId] : undefined));
  const people = here(s);
  if (!spaceId)
    return (
      <button type="button" className="icon-btn" onClick={onClick} aria-label={t('Пригласить в список')} title={t('Пригласить в список')}>
        <UserPlus />
      </button>
    );
  const label = t('Общий доступ') + (people.length ? ': ' + people.map((p) => personName(s, p.id)).join(', ') : '');
  const shown = people.length > 3 ? people.slice(0, 2) : people;
  return (
    <button type="button" className="tg-people" onClick={onClick} aria-label={label} title={label}>
      {people.length ? shown.map((p) => <Avatar key={p.id} id={p.id} name={p.name} of={s} />) : <UserPlus size={20} />}
      {people.length > shown.length && <span className="tg-ava tg-more">+{people.length - shown.length}</span>}
    </button>
  );
}

/** Кружок в строке задачи: кто делает, а у выполненной — кто отметил */
export function TaskPerson({ spaceId, assignee, doneBy, done }: { spaceId: string; assignee?: string; doneBy?: string; done?: boolean }) {
  const s = useTogether((x) => x.spaces[spaceId]);
  const id = done ? doneBy : assignee;
  if (!id || !s) return null;
  const who = personName(s, id);
  return <Avatar id={id} name={realName(s, id) || who} size={24} of={s} title={done ? t('Кто выполнил: {name}', { name: who }) : t('Кто делает: {name}', { name: who })} />;
}
