/**
 * Плавный список в React. Положить в компонент, который рисует строки, и пометить разметку (см. listMove.ts):
 *   const list = useRef<HTMLDivElement>(null);
 *   <div ref={list}> … группы data-lm="box", строки data-flip={id} … </div>
 *   <ListMotion root={list} scope={выбранный список + вид} />
 * scope — другой список: без движения. turn — другая страница на том же месте (день, месяц): строки не летают,
 * но соседние блоки плавно едут. Класс, а не хук: только getSnapshotBeforeUpdate видит страницу прямо перед изменением.
 */
import { Component, type RefObject } from 'react';
import { captureList, dropGhosts, listBusy, playList, type ListShot } from './listMove';
import './listMove.css';

interface Props {
  root: RefObject<HTMLElement | null>;
  scope?: string;
  turn?: string;
}

/** Первые данные раздела встают на место без движения */
const SETTLE_MS = 600;

export class ListMotion extends Component<Props> {
  born = 0;
  componentDidMount() {
    this.born = performance.now();
    this.props.root.current?.setAttribute('data-lm-root', '');
  }
  getSnapshotBeforeUpdate(prev: Props): ListShot | null {
    if (listBusy() || prev.scope !== this.props.scope || performance.now() - this.born < SETTLE_MS) return null;
    return captureList(this.props.root.current);
  }
  componentDidUpdate(prev: Props, _: unknown, shot: ListShot | null) {
    const root = this.props.root.current;
    root?.setAttribute('data-lm-root', '');
    if (shot) playList(shot, prev.turn !== this.props.turn);
    else if (prev.scope !== this.props.scope) dropGhosts(root);
  }
  render() {
    return null;
  }
}
