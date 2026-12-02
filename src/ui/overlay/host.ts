/**
 * Место в body для портала окна или меню, из которого они уходят красиво.
 * React при размонтировании зовёт host.removeChild(узел). Логика к этому моменту уже закрыта, а живой узел остаётся
 * в DOM — без нажатий, фокуса и роли окна — и доигрывает уход с текущего места и скорости. Потом удаляется вместе с местом.
 */
import { useInsertionEffect, useRef, useState } from 'react';

/** Показать уход. Узел удалят, когда обещание выполнится (нет обещания — сразу) */
export type Leave = (node: HTMLElement) => Promise<unknown> | undefined;

/** «Конец» движения может не прийти — дольше этого уходящий узел не живёт */
const LEAVE_MAX_MS = 1500;

/** Уходящий узел — только картинка: для проверок и дикторов он не окно, нажатия и фокус мимо него */
function seal(node: HTMLElement) {
  node.classList.add('is-leaving');
  node.inert = true;
  for (const el of [node, ...node.querySelectorAll('[aria-modal], [role="dialog"], [role="alertdialog"], [role="menu"]')]) {
    el.removeAttribute('aria-modal');
    el.removeAttribute('role');
  }
  // выбор в таком же новом окне не должен сбросить переключатели в уходящем (и наоборот)
  node.querySelectorAll('input[type="radio"]').forEach((el) => el.removeAttribute('name'));
  node.querySelectorAll<HTMLMediaElement>('audio, video').forEach((el) => el.pause());
  // после коммита: во время него React вернул бы фокус обратно
  queueMicrotask(() => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && node.contains(el)) el.blur();
  });
}

export function createHost(leave: Leave): HTMLDivElement {
  const host = document.createElement('div');
  const remove = (node: Node) => {
    if (node.parentNode === host) Node.prototype.removeChild.call(host, node);
    if (!host.firstChild) host.remove();
  };
  host.removeChild = <T extends Node>(node: T): T => {
    if (!(node instanceof HTMLElement) || !host.isConnected) {
      remove(node);
      return node;
    }
    const timer = setTimeout(() => remove(node), LEAVE_MAX_MS);
    const done = () => {
      clearTimeout(timer);
      remove(node);
    };
    try {
      seal(node);
      const gone = leave(node);
      if (gone) gone.then(done, done);
      else done();
    } catch {
      // без анимации, но с экрана окно всё равно уйдёт
      done();
    }
    return node;
  };
  return host;
}

/** Контейнер для createPortal(…, host). В body он встаёт раньше эффектов вёрстки: autoFocus и замеры внутри работают */
export function useHost(leave: Leave): HTMLDivElement {
  const latest = useRef(leave);
  useInsertionEffect(() => {
    latest.current = leave;
  });
  const [host] = useState(() => createHost((node) => latest.current(node)));
  useInsertionEffect(() => {
    document.body.append(host);
    // портал так ничего и не показал — пустое место убираем сами
    return () => queueMicrotask(() => !host.firstChild && host.remove());
  }, [host]);
  return host;
}
