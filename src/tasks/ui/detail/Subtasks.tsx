/**
 * Подзадачи окна задачи (design-final §6, прививка из A): ствол-ветка в левом поле — линия 2 px, у выполненных
 * она цвета метки; короткие перемычки к кружкам. Строки 44, «+ Подзадача».
 * В заголовке — «2 из 5 · 40%» и тонкая полоса под ним: сколько готово до выполнения задачи
 * (пункты и отдельные задачи из них вместе — пожелание №19).
 * Текст пишется, когда курсор уходит из строки; Enter — новая строка ниже, ⌫ в пустой — убрать, Alt+↑/↓ — переставить.
 */
import { useRef, useState } from 'react';
import { ArrowSquareOut, Bell, Check, Plus, X } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { hapticSelection } from '../../../ui/haptics';
import { motionLevel } from '../../../ui/motion/motion';
import { uid } from '../../../utils/tree';
import { todayYmd } from '../../../utils/mapTasks';
import { checkAt, checkRemindLabel } from '../../checkRemind';
import { subtaskProgress, type ChecklistItem, type TaskItem } from '../../model';
import { askNotifyIfNeeded } from '../../sync';
import { CheckRemindSheet } from './CheckRemindSheet';

type SetList = (fn: (c: ChecklistItem[]) => ChecklistItem[]) => void;
type Of = Pick<TaskItem, 'date' | 'time' | 'repeat'>;

function Row({ item, task, onChange, onDelete, onEnter, onMove, onPromote, onBell }: {
  item: ChecklistItem;
  task: Of;
  onBell(): void;
  onChange(p: Partial<ChecklistItem>): void;
  onDelete(): void;
  onPromote(): void;
  onEnter(): void;
  onMove(dir: -1 | 1): void;
}) {
  const [text, setText] = useState(item.text);
  // текст сменили снаружи (отмена, другое устройство) — взять новый
  const [seen, setSeen] = useState(item.text);
  if (seen !== item.text) {
    setSeen(item.text);
    setText(item.text);
  }
  const at = checkAt(task, item);
  const when = checkRemindLabel(task, item, todayYmd());
  return (
    <li className={'tdx-sub' + (item.done ? ' is-done' : '')}>
      <button
        type="button"
        className="tdx-knot"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.text || t('Подзадача')}
        onClick={() => {
          hapticSelection();
          onChange({ done: !item.done });
        }}
      >
        <i aria-hidden="true">{item.done && <Check weight="bold" />}</i>
      </button>
      <input
        data-ck={item.id}
        className="tdx-sub-tx"
        value={text}
        placeholder={t('Подзадача')}
        enterKeyHint="next"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (text.trim() ? text !== item.text && onChange({ text }) : onDelete())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (text.trim()) {
              if (text !== item.text) onChange({ text });
              onEnter();
            }
          } else if (e.key === 'Backspace' && !text) {
            e.preventDefault();
            // курсор — в строку выше (клавиатура телефона не уходит); пустая строка убирается сама, при уходе курсора
            const prev = e.currentTarget.closest('li')?.previousElementSibling?.querySelector('input');
            if (prev) prev.focus({ preventScroll: true });
            else onDelete();
          } else if (e.altKey && e.key === 'ArrowUp') onMove(-1);
          else if (e.altKey && e.key === 'ArrowDown') onMove(1);
        }}
      />
      {item.remind && !item.done ? (
        <button type="button" className={'tdx-sub-when' + (at && at.at < Date.now() && !task.repeat ? ' is-past' : '')} onClick={onBell} aria-label={t('Напоминание: {when}', { when })}>
          <Bell weight="fill" aria-hidden="true" />
          {when}
        </button>
      ) : (
        !item.done && (
          <button type="button" className="tdx-sub-act" onClick={onBell} aria-label={t('Напомнить о пункте')} title={t('Напомнить о пункте')}>
            <Bell />
          </button>
        )
      )}
      <button type="button" className="tdx-sub-act" onClick={onPromote} aria-label={t('Сделать отдельной задачей')} title={t('Сделать отдельной задачей — со своей датой и напоминанием')}>
        <ArrowSquareOut />
      </button>
      <button type="button" className="tdx-sub-act" onClick={onDelete} aria-label={t('Удалить подзадачу')}>
        <X />
      </button>
    </li>
  );
}

/** Поле с курсором уехало вниз (строка добавилась выше) — подтянуть его к виду, над доком */
function keepInView(el: HTMLElement | null) {
  if (el && document.activeElement === el) el.scrollIntoView({ block: 'nearest', behavior: motionLevel() === 'full' ? 'smooth' : 'auto' });
}

function AddRow({ onAdd }: { onAdd(text: string): void }) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const add = () => {
    if (!text.trim()) return;
    onAdd(text.trim());
    setText('');
    requestAnimationFrame(() => keepInView(input.current));
  };
  return (
    <li className="tdx-sub is-add">
      <span className="tdx-knot" aria-hidden="true">
        <i>
          <Plus weight="bold" />
        </i>
      </span>
      <input
        ref={input}
        className="tdx-sub-tx"
        value={text}
        placeholder={t('Подзадача')}
        aria-label={t('Добавить подзадачу')}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
      />
    </li>
  );
}

/** kids — отдельные задачи из пунктов (выполнено из скольких): идут в общий счёт */
export function Subtasks({ task, list, setList, onPromote, kids }: { task: Of; list: ChecklistItem[]; setList: SetList; onPromote(id: string): void; kids?: { done: number; total: number } }) {
  const prog = subtaskProgress(list, kids);
  const [bell, setBell] = useState<string | null>(null);
  const belled = list.find((c) => c.id === bell);
  return (
    <section className="tdx-subs" aria-label={t('Подзадачи')}>
      <h3 className="tdx-sec">
        {t('Подзадачи')}
        {prog && <span>{t('{n} из {m}', { n: prog.done, m: prog.total })}</span>}
        {prog && <b className={'tdx-pct' + (prog.pct === 100 ? ' is-full' : '')}>{prog.pct}%</b>}
      </h3>
      {prog && (
        <div
          className={'tdx-prog' + (prog.pct === 100 ? ' is-full' : '')}
          role="progressbar"
          aria-label={t('Готово подзадач')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={prog.pct}
          aria-valuetext={prog.pct === 100 ? t('Все подзадачи готовы') : t('Осталось {n} из {m}', { n: prog.total - prog.done, m: prog.total })}
        >
          <i style={{ width: `${prog.pct}%` }} />
        </div>
      )}
      <ul className="tdx-tree">
        {list.map((c, i) => (
          <Row
            key={c.id}
            item={c}
            task={task}
            onBell={() => setBell(c.id)}
            onChange={(p) => setList((all) => all.map((x) => (x.id === c.id ? { ...x, ...p } : x)))}
            onDelete={() => setList((all) => all.filter((x) => x.id !== c.id))}
            onPromote={() => onPromote(c.id)}
            onEnter={() => {
              const n = { id: uid(), text: '', done: false };
              setList((all) => [...all.slice(0, i + 1), n, ...all.slice(i + 1)]);
              setTimeout(() => {
                const el = document.querySelector<HTMLInputElement>(`[data-ck="${n.id}"]`);
                el?.focus({ preventScroll: true });
                keepInView(el);
              }, 30);
            }}
            onMove={(dir) =>
              setList((all) => {
                const j = i + dir;
                if (j < 0 || j >= all.length) return all;
                const a = [...all];
                [a[i], a[j]] = [a[j], a[i]];
                return a;
              })
            }
          />
        ))}
        <AddRow onAdd={(text) => setList((all) => [...all, { id: uid(), text, done: false }])} />
      </ul>
      {belled && (
        <CheckRemindSheet
          task={task}
          item={belled}
          onClose={() => setBell(null)}
          onSave={(remind) => {
            setList((all) =>
              all.map((x) => {
                if (x.id !== belled.id) return x;
                const { remind: _r, ...rest } = x;
                return remind ? { ...rest, remind } : rest;
              }),
            );
            if (remind) void askNotifyIfNeeded();
          }}
        />
      )}
    </section>
  );
}
