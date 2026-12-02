import { LayoutTemplate, ListChecks, Pencil, Trash2 } from 'lucide-react';
import { askText } from '../../ui/dialogs';
import { primeKeyboard } from '../../ui/keyboard';
import { Sheet } from '../../ui/sheet/Sheet';
import { toast } from '../../store/appStore';
import type { TaskItem, TaskTemplate } from '../model';
import { mutateTasks, useTasks } from '../store';
import { uid } from '../../utils/tree';
import { t } from '../../i18n/index';
import { deleteTaskTemplate, renameTaskTemplate, taskFromTemplate } from '../templates';
import '../../views/tasksSheets.css';

/** один и тот же пустой список: новый [] в селекторе — бесконечная перерисовка */
const NO_TEMPLATES: TaskTemplate[] = [];

/** Удалить без вопроса, «Вернуть» в уведомлении. Вернувшийся шаблон получает новый id: старый уже помечен удалённым для синхронизации */
function removeTemplate(tpl: TaskTemplate) {
  deleteTaskTemplate(tpl.id);
  toast(t('Шаблон «{name}» удалён', { name: tpl.name }), {
    label: t('Вернуть'),
    run: () => mutateTasks((d) => void (d.templates = [...(d.templates ?? []), { ...tpl, id: uid(), updatedAt: Date.now() }])),
  });
}

/** Список шаблонов задач: нажатие — новая задача по шаблону (с датой и списком текущего раздела) */
export function TaskTemplatesSheet({ preset, onClose }: { preset: Partial<TaskItem>; onClose: () => void }) {
  const templates = useTasks((s) => s.data?.templates ?? NO_TEMPLATES);
  const sorted = [...templates].sort((a, b) => b.createdAt - a.createdAt);

  const use = (id: string) => {
    const task = taskFromTemplate(id, preset);
    onClose();
    if (task) toast(t('Задача «{title}» создана по шаблону', { title: task.title }));
  };

  return (
    <Sheet title={t('Шаблоны задач')} width={480} className="tk-tpl-sheet" onClose={onClose}>
      {sorted.length === 0 ? (
        <p className="tk-tpl-empty">
          <LayoutTemplate size={18} aria-hidden="true" />{' '}
          {t('Шаблонов пока нет. Откройте задачу, которую делаете снова и снова (сборы в поездку, отчёт, уборка), и в меню «⋯» выберите «Сохранить как шаблон» — название, описание, чек-лист, теги и время сохранятся.')}
        </p>
      ) : (
        <div className="tk-tpl-list">
          {sorted.map((tpl) => (
            <div key={tpl.id} className="tk-tpl-row">
              <button type="button" className="tk-tpl-use" onClick={() => use(tpl.id)}>
                <span className="tk-tpl-name ellipsis">{tpl.name}</span>
                <span className="tk-tpl-sub ellipsis">
                  {tpl.checklist.length > 0 && (
                    <>
                      <ListChecks size={13} aria-hidden="true" /> {tpl.checklist.length} ·{' '}
                    </>
                  )}
                  {[tpl.time, ...tpl.tags.map((g) => '#' + g)].filter(Boolean).join(' · ') || (tpl.title !== tpl.name ? tpl.title : t('Задача'))}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Переименовать шаблон')}
                onClick={async () => {
                  primeKeyboard();
                  const n = await askText(t('Название шаблона'), { value: tpl.name });
                  if (n?.trim()) renameTaskTemplate(tpl.id, n);
                }}
              >
                <Pencil size={18} />
              </button>
              <button type="button" className="icon-btn" aria-label={t('Удалить шаблон')} onClick={() => removeTemplate(tpl)}>
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
