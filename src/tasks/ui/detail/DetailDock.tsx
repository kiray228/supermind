/**
 * Низ окна задачи (design-final §6): док Важно · Куда · Теги (подписи — значения) + «Выполнить» 132×54.
 * Каждый раздел дока открывает свою страницу в поле под доком, как в быстром вводе; повторное касание — закрывает.
 * Поле появляется под доком: док не прыгает — едет со старого места пружиной move (низ стоит, верх едет).
 * Над доком — переход 18 px к фону, строка над ним не режется.
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Flag, Hash, Tray } from '@phosphor-icons/react';
import { t, tn } from '../../../i18n/index';
import { Dock, type DockItem } from '../../../ui/kit/dock/Dock';
import { FieldArea } from '../../../ui/kit/dock/FieldArea';
import { track, type Track } from '../../../ui/motion/motion';
import { PRIORITY_META } from '../../../utils/mapTasks';
import type { Priority, TaskItem, TaskList } from '../../model';

export type DockPage = 'prio' | 'list' | 'tags' | null;

const prioDock = (p: Priority) => [undefined, t('Выс.'), t('Сред.'), t('Низк.')][p];
const prioFull = (p: Priority) => [t('Без приоритета'), t('Высокий'), t('Средний'), t('Низкий')][p];

export function DetailDock({ task, list, page, onPage, pages, action }: {
  task: TaskItem;
  list?: TaskList;
  page: DockPage;
  onPage(p: DockPage): void;
  pages: Record<Exclude<DockPage, null>, ReactNode>;
  action: { label: string; onClick(): void; disabled?: boolean };
}) {
  const box = useRef<HTMLDivElement>(null);
  const mv = useRef<HTMLDivElement>(null);
  const tr = useRef<Track<{ y: number }>>(null);
  const top = useRef<number | null>(null);

  // поле открылось или закрылось: док едет со старого места (верх низа — его offsetTop в окне)
  useLayoutEffect(() => {
    const el = mv.current;
    const foot = box.current?.parentElement;
    if (!el || !foot) return;
    tr.current ??= track({ y: 0 }, [{ el, css: (v) => ({ transform: v.y ? `translate3d(0, ${v.y}px, 0)` : 'none' }) }]);
    const now = foot.offsetTop;
    const old = top.current;
    top.current = now;
    if (old === null || Math.abs(old - now) < 0.5) return;
    const v = tr.current.shift({ y: old - now });
    void tr.current.go({ y: 0 }, 'move', { velocity: v });
  }, [page]);
  useLayoutEffect(() => {
    const foot = box.current?.parentElement;
    if (foot && !tr.current?.moving) top.current = foot.offsetTop;
  });

  const p = task.priority;
  const tags = task.tags;
  const items: DockItem[] = [
    {
      id: 'prio',
      icon: <Flag weight={p ? 'fill' : 'regular'} color={p ? PRIORITY_META[p].color : undefined} />,
      label: t('Важно@@dock'),
      value: prioDock(p),
      set: p > 0,
      aria: `${t('Важность')}: ${prioFull(p)}`,
    },
    {
      id: 'list',
      icon: <Tray weight="fill" color={list?.color} />,
      label: t('Куда@@dock'),
      value: list?.name,
      set: true,
      aria: `${t('Список')}: ${list?.name ?? ''}`,
    },
    {
      id: 'tags',
      icon: <Hash weight={tags.length ? 'bold' : 'regular'} />,
      label: t('Теги@@dock'),
      value: tags.length === 1 ? `#${tags[0]}` : tags.length ? `${tags.length} ${tn(tags.length, 'тег', 'тега', 'тегов')}` : undefined,
      set: tags.length > 0,
      aria: `${t('Теги')}: ${tags.length ? tags.map((x) => '#' + x).join(' ') : t('нет')}`,
    },
  ];

  return (
    <div ref={box} className={'tdx-foot' + (page ? ' is-open' : '')}>
      <i className="tdx-fade" aria-hidden="true" />
      <div ref={mv} className="tdx-foot-mv">
        <div className="tdx-dock">
          <Dock
            label={t('Свойства задачи')}
            items={items}
            active={page ?? undefined}
            onPick={(id) => onPage(id === page ? null : (id as DockPage))}
            action={{ kind: 'text', label: action.label, onClick: action.onClick, disabled: action.disabled }}
          />
        </div>
        {page && <FieldArea page={page} pages={pages} onBack={() => onPage(null)} />}
      </div>
    </div>
  );
}
