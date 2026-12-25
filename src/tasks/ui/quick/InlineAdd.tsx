/**
 * Строка ввода прямо в списке задач (раздел, колонка доски, квадрант матрицы): одна строка, Enter — задача в этом месте.
 * Даты, #теги, ~списки и !1 узнаются, как в окне быстрого ввода (quickResolve.ts), распознанное подчёркнуто рисками.
 * Набран текст — под строкой «когда» чипом с × (место раздела — тоже: снимается одним касанием) и «Подробнее…»:
 * текст и выбранное уходят в окно быстрого ввода, где есть дата, время, список, теги.
 */
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { FlagPennant } from '@phosphor-icons/react';
import { t } from '../../../i18n/index';
import { Chip, ChipRow } from '../../../ui/kit/Chip';
import { isEvent, type TaskItem } from '../../model';
import { toast } from '../../../store/appStore';
import { deadlineLabel } from '../../deadline';
import { afterAdd, clearDeadline, clearQuick, emptyQuick, keepWhenWords, resolveQuick, saidWhen, typeQuick, type QuickState } from '../../quickResolve';
import { addTask, openQuickAdd, openTask, useTasks } from '../../store';
import { askNotifyIfNeeded } from '../../sync';
import { whenCtx, whenSummary } from '../../when';
import { handDraft, plainMode } from './draft';
import './quick.css';

export function SmartInput({ preset, onAdded }: { preset: Partial<TaskItem>; compact?: boolean; onAdded?: (t: TaskItem) => void }) {
  const data = useTasks((s) => s.data);
  const [st, setSt] = useState<QuickState>(emptyQuick);
  const lists = data?.lists;
  const prefs = data?.prefs;
  const r = useMemo(() => resolveQuick(st.text, { rejected: st.rejected, manual: st.manual, preset, lists, prefs, plain: plainMode() }), [st, preset, lists, prefs]);
  const today = whenCtx(prefs).today;
  const mirror = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // длинная строка прокручивается — риски едут вместе с текстом
  const follow = () => mirror.current && field.current && (mirror.current.scrollLeft = field.current.scrollLeft);
  useLayoutEffect(() => void follow(), [st.text]);

  const add = () => {
    if (!r.title.trim()) return;
    const task = addTask(r.task);
    if (!task) return;
    setSt(afterAdd(st));
    if (task.date && task.reminders.length) void askNotifyIfNeeded();
    // «событие: …» в списке задач: событие живёт в календаре — здесь его не будет, говорим, куда оно ушло
    if (isEvent(task)) toast(t('Событие добавлено в календарь'), { label: t('Открыть'), run: () => openTask(task.id) });
    onAdded?.(task);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      add();
    } else if (e.key === 'Escape' && st.text) {
      e.preventDefault();
      e.stopPropagation();
      setSt(emptyQuick());
    }
  };
  /** В окно быстрого ввода — с этим текстом и выбранным (фокус ставится прямо в касании) */
  const more = () => {
    handDraft(st);
    setSt(emptyQuick());
    openQuickAdd(preset);
  };

  return (
    <div className="kt-qi">
      <div className="kt-qi-field">
        <div ref={mirror} className="kt-qi-mirror" aria-hidden="true">
          {pieces(st.text, r.parts).map((p, i) => (p.hit ? <mark key={i}>{p.s}</mark> : <span key={i}>{p.s}</span>))}
        </div>
        <input
          ref={field}
          className="kt-qi-input"
          value={st.text}
          enterKeyHint="done"
          autoComplete="off"
          placeholder={t('Добавить задачу…')}
          aria-label={t('Добавить задачу…')}
          onChange={(e) => setSt(typeQuick(st, e.target.value))}
          onKeyDown={onKey}
          onScroll={follow}
          onSelect={follow}
        />
      </div>
      {!!st.text.trim() && (
        <div className="kt-qi-row" onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}>
          <ChipRow label={t('Дата')} pinned={<Chip onClick={more}>{t('Подробнее…')}</Chip>}>
            {r.when.date && (
              <Chip kind="value" mark={saidWhen(r)} onClick={more} onClear={() => setSt(clearQuick(st, r, 'date'))} clearLabel={t('Убрать дату')}>
                {whenSummary(r.when, today)}
              </Chip>
            )}
            {r.deadline && (
              <Chip kind="value" mark icon={<FlagPennant weight="fill" aria-hidden="true" />} onClear={() => setSt(clearDeadline(st, r))} clearLabel={t('Убрать срок')}>
                {deadlineLabel(r.deadline, today)}
              </Chip>
            )}
            {saidWhen(r) && <Chip onClick={() => setSt(keepWhenWords(st, r))}>{t('Оставить словами')}</Chip>}
          </ChipRow>
        </div>
      )}
    </div>
  );
}

function pieces(text: string, parts: readonly { start: number; end: number }[]) {
  const out: { s: string; hit: boolean }[] = [];
  let i = 0;
  for (const p of [...parts].sort((a, b) => a.start - b.start)) {
    if (p.start < i || p.end > text.length) continue;
    if (p.start > i) out.push({ s: text.slice(i, p.start), hit: false });
    out.push({ s: text.slice(p.start, p.end), hit: true });
    i = p.end;
  }
  out.push({ s: text.slice(i), hit: false });
  return out;
}
