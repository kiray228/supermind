/**
 * Что будет при удалении — деревом: корень — сам объект (карточка), красные узлы — что удалится,
 * зелёные полые — что останется. Последствие одно — просто строка под карточкой.
 *   <AskTree root={{ icon: <ListChecks/>, title: 'Питч', sub: 'Работа · завтра' }} lose={['5 шагов']} keep={['6 заметок останутся']} />
 */
import type { ReactNode } from 'react';
import { cx } from './cx';
import './tokens.css';
import './kit.css';

export function AskTree({ root, lose, keep = [] }: { root: { icon?: ReactNode; title: string; sub?: string }; lose: string[]; keep?: string[] }) {
  const items = [...lose.map((s) => ({ s, keep: false })), ...keep.map((s) => ({ s, keep: true }))];
  const tree = items.length >= 2;
  return (
    <div className={cx('kt-ask', tree && 'is-tree')}>
      <div className="kt-ask-root">
        <span className="kt-ask-ico" aria-hidden="true">
          {root.icon}
        </span>
        <span className="kt-ask-title">
          <b>{root.title}</b>
          {root.sub && <small>{root.sub}</small>}
        </span>
      </div>
      {items.length > 0 && (
        <ul className="kt-ask-tree">
          {items.map((x, i) => (
            <li key={i} className={x.keep ? 'is-keep' : 'is-lose'}>
              <i aria-hidden="true" />
              {x.s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
