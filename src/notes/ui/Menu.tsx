import type { ReactNode } from 'react';
import { Menu, MenuItem as Item } from '../../ui/menu/Menu';

export type MenuAnchor = HTMLElement | { x: number; y: number };
export { MenuLabel, MenuSep } from '../../ui/menu/Menu';

/**
 * Меню заметок — обёртка над общим Menu (src/ui/menu): растёт из кнопки или точки, держится над клавиатурой и ниже выреза,
 * выбор пункта закрывает меню. keepFocus — курсор остаётся в тексте (меню при вводе не становится листом).
 */
export function NtMenu({ anchor, onClose, children, keepFocus, className = '' }: { anchor: MenuAnchor; onClose: () => void; children: ReactNode; keepFocus?: boolean; className?: string }) {
  return (
    <Menu anchor={anchor} onClose={onClose} keepFocus={keepFocus} className={`nt-menu ${className}`.trim()}>
      {children}
    </Menu>
  );
}

/** active — текущий вариант (папка заметки, выбранная подсказка при вводе); indent — уровень вложенности (папки внутри папок) */
export function MenuItem({ icon, label, onClick, danger, active, hint, indent = 0 }: { icon?: ReactNode; label: string; onClick: () => void; danger?: boolean; active?: boolean; hint?: string; indent?: number }) {
  return (
    <Item icon={icon ?? null} onClick={onClick} danger={danger} hint={hint && <span className="nt-mi-hint">{hint}</span>} className={[active ? 'is-current' : '', indent ? 'nt-mi-indent' : ''].filter(Boolean).join(' ') || undefined}>
      {indent ? <span style={{ paddingInlineStart: Math.min(indent, 6) * 14 }}>{label}</span> : label}
    </Item>
  );
}
