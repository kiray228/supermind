import type { ReactNode, RefObject } from 'react';
import { Menu } from '../../ui/menu/Menu';

/**
 * Всплывающее меню задач — обёртка над общим Menu (src/ui/menu): растёт из кнопки, держится в видимой части экрана,
 * Escape и «назад» закрывают его, на телефоне при множестве пунктов — лист. Прямые кнопки-дети — пункты;
 * закрывает меню сам вызывающий (как раньше).
 */
export function Popover({
  anchor,
  onClose,
  align = 'left',
  label,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  align?: 'left' | 'right';
  label?: string;
  children: ReactNode;
}) {
  return (
    <Menu anchor={anchor} onClose={onClose} align={align === 'right' ? 'end' : 'start'} label={label} closeOnPick={false}>
      {children}
    </Menu>
  );
}
