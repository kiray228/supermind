/**
 * Разделы списка на экране «Задачи»: шапка раздела (свернуть, «+», меню; удержать и повести — переставить)
 * и «Добавить раздел». Данные и правила — в sections.ts и store.ts.
 */
import { useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import type { ID } from '../../types';
import { askText } from '../../ui/dialogs';
import { useLongPressDrag } from '../../ui/gestures';
import { primeKeyboard } from '../../ui/keyboard';
import { Menu, MenuItem, MenuSep } from '../../ui/menu/Menu';
import { moveAround } from '../../ui/motion/listMove';
import type { TaskSection } from '../model';
import { stepTarget } from '../order';
import { addSection, deleteSection, placeSection, renameSection, restoreSection } from '../store';
import { liftRow, startTouchDrag } from './touchDrag';

/** Имя нового раздела; раздел сразу в списке */
export async function askSection(listId: ID) {
  // iPhone: клавиатуру для имени можно поднять только прямо в касании
  primeKeyboard();
  const name = (await askText(t('Новый раздел'), { placeholder: t('Напр. «Кухня»'), okText: t('Добавить') }))?.trim();
  if (name) addSection(listId, name);
}

export function AddSection({ listId, column }: { listId: ID; column?: boolean }) {
  return (
    <button type="button" className={column ? 'tk-sec-add tk-sec-add-col' : 'tk-sec-add'} onClick={() => void askSection(listId)}>
      <Plus size={16} aria-hidden="true" /> {t('Добавить раздел')}
    </button>
  );
}

const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Шапка раздела в списке и в канбане (там её не сворачивают: onToggle нет) */
export function SectionHead({ listId, section, all, count, open = true, onToggle, onAdd }: {
  listId: ID;
  section: TaskSection;
  /** все разделы по порядку — для «Выше» и «Ниже» */
  all: TaskSection[];
  count: number;
  open?: boolean;
  onToggle?: () => void;
  /** «+» в шапке; в канбане его нет — там «Добавить» внизу колонки */
  onAdd?: () => void;
}) {
  const head = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const press = useLongPressDrag(
    () => setMenu(true),
    (x, y) => head.current && startTouchDrag(section.id, head.current, x, y, 'section'),
    (x, y) => (head.current ? liftRow(head.current, x, y) : () => undefined),
  );
  const step = (dir: 'up' | 'down') => {
    const to = stepTarget(all, section.id, dir);
    return to && (() => moveAround([], () => placeSection(listId, section.id, to.targetId, to.place)));
  };
  const up = step('up');
  const down = step('down');
  const rename = async () => {
    const name = (await askText(t('Переименовать раздел'), { value: section.name }))?.trim();
    if (name && name !== section.name) renameSection(listId, section.id, name);
  };
  const remove = () => {
    deleteSection(listId, section.id);
    toast(count ? t('Раздел «{name}» удалён, задачи остались в списке', { name: section.name }) : t('Раздел «{name}» удалён', { name: section.name }), {
      label: t('Вернуть'),
      run: () => restoreSection(listId, section),
    });
  };
  const title: ReactNode = (
    <>
      <span className="tk-group-title">{section.name}</span>
      <span className="tk-group-count">{count || ''}</span>
    </>
  );
  return (
    <div
      ref={head}
      className="tk-group-head tk-sec-head"
      draggable={mouse}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/sm-section', section.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      {...press}
    >
      {onToggle ? (
        <button type="button" className="tk-toggle tk-group-toggle" onClick={(e) => moveAround([e.currentTarget], onToggle)} aria-expanded={open}>
          <ChevronDown size={16} className={`tk-caret${open ? '' : ' shut'}`} />
          {title}
        </button>
      ) : (
        <div className="tk-group-toggle">{title}</div>
      )}
      {onAdd && (
        <button type="button" className="tk-sec-btn" onClick={onAdd} aria-label={t('Добавить в раздел «{name}»', { name: section.name })}>
          <Plus size={19} />
        </button>
      )}
      <button ref={more} type="button" className="tk-sec-btn" onClick={() => setMenu(true)} aria-label={t('Действия с разделом «{name}»', { name: section.name })} aria-haspopup="menu" aria-expanded={menu}>
        <MoreHorizontal size={19} />
      </button>
      {menu && (
        <Menu anchor={more} align="end" title={section.name} label={t('Действия с разделом «{name}»', { name: section.name })} onClose={() => setMenu(false)}>
          <MenuItem icon={<Pencil />} onClick={() => void rename()}>
            {t('Переименовать')}
          </MenuItem>
          {up && (
            <MenuItem icon={<ArrowUp />} onClick={up}>
              {t('Выше')}
            </MenuItem>
          )}
          {down && (
            <MenuItem icon={<ArrowDown />} onClick={down}>
              {t('Ниже')}
            </MenuItem>
          )}
          <MenuSep />
          <MenuItem icon={<Trash2 />} danger onClick={remove}>
            {t('Удалить раздел')}
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}

/** Свёрнутые разделы — на этом устройстве */
const SHUT = 'sm-tasks-shut';
const readShut = (): ID[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SHUT) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as ID[]) : [];
  } catch {
    return [];
  }
};
export function useShut(): [ID[], (id: ID) => void] {
  const [shut, setShut] = useState(readShut);
  return [
    shut,
    (id) => {
      const next = shut.includes(id) ? shut.filter((x) => x !== id) : [...shut, id].slice(-200);
      setShut(next);
      try {
        localStorage.setItem(SHUT, JSON.stringify(next));
      } catch {
        /* хранилище недоступно */
      }
    },
  ];
}
