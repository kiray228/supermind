/**
 * Переводчик страниц (Chrome, Safari, расширения) заменяет текст в странице своими узлами. React потом убирает или вставляет
 * рядом с узлом, которого на прежнем месте уже нет, — «NotFoundError: The object can not be found here», и раздел падает
 * (отчёт 39: испанский macOS, когда испанского интерфейса ещё не было). Такие вызовы теперь не ошибка.
 */
export function installDomGuard(proto: Pick<Node, 'removeChild' | 'insertBefore'> = Node.prototype) {
  const remove = proto.removeChild;
  const insert = proto.insertBefore;
  proto.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) {
      // узел уже переехал внутрь обёртки переводчика — убрать его оттуда
      if (child.parentNode && this.contains(child)) remove.call(child.parentNode, child);
      return child;
    }
    return remove.call(this, child) as T;
  };
  proto.insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (!ref || ref.parentNode === this) return insert.call(this, node, ref) as T;
    // ref внутри обёртки переводчика — вставить перед самой обёрткой; его нет совсем — в конец
    let at: Node | null = this.contains(ref) ? ref : null;
    while (at && at.parentNode !== this) at = at.parentNode;
    return insert.call(this, node, at) as T;
  };
}
