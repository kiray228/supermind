/** Метка крайнего срока «до 15 янв» в строках задач: серая, за три дня — жёлтая, в день срока и позже — красная */
import { FlagPennant } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { deadlineLabel, deadlineOf, deadlineTone } from '../deadline';
import type { TaskItem } from '../model';

export function DeadlineTag({ task, today }: { task: TaskItem; today: string }) {
  const d = deadlineOf(task);
  if (!d) return null;
  const closed = task.done || task.wontDo;
  return (
    <span className={`dl-tag is-${closed ? 'far' : deadlineTone(d, today)}`} title={t('Крайний срок')}>
      <FlagPennant size={13} weight="fill" aria-label={t('Крайний срок')} />
      {deadlineLabel(d, today)}
    </span>
  );
}
