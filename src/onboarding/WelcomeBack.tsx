/** Окно «С возвращением!» — после перерыва от 3 дней: без упрёков, с одним простым шагом */
import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Flame, Sprout } from 'lucide-react';
import { Sheet } from '../ui/sheet/Sheet';
import { useApp } from '../store/appStore';
import { ensureTasks, rescheduleTasks, useTasks } from '../tasks/store';
import { isActive } from '../tasks/model';
import { t, tn } from '../i18n/index';
import { todayYmd } from '../utils/mapTasks';
import { useProgress } from '../progress/hooks';

export default function WelcomeBack({ onClose }: { onClose: () => void }) {
  const p = useProgress();
  const tasks = useTasks((s) => s.data);
  const go = useApp((s) => s.go);
  const [moved, setMoved] = useState<number | null>(null);
  const today = todayYmd();

  useEffect(() => {
    void ensureTasks().catch(() => undefined);
  }, []);

  const overdue = useMemo(() => (tasks?.tasks ?? []).filter((x) => isActive(x) && !!x.date && x.date < today), [tasks, today]);

  // отмена — в уведомлении; после неё просроченные снова здесь, и кнопка снова работает
  const moveOverdue = () => setMoved(rescheduleTasks(overdue.map((x) => x.id), 'today') || null);

  const startHabit = () => {
    onClose();
    go('habits');
  };

  const lv = p?.level;
  const best = p?.counters.bestStreak ?? 0;

  return (
    <Sheet
      onClose={onClose}
      width={480}
      className="wn-sheet wb-sheet"
      label={t('С возвращением!')}
      head={
        <div className="wn-head">
          <span className="wn-badge" aria-hidden="true">
            <span className="wb-wave">👋</span>
          </span>
          <div>
            <h2 id="wb-title">{t('С возвращением!')}</h2>
            <p className="wn-sub">{t('Рады видеть вас снова')}</p>
          </div>
        </div>
      }
      foot={
        <div className="wb-actions">
          {overdue.length > 0 || moved !== null ? (
            <button type="button" className="btn btn-block wb-btn" onClick={moveOverdue} disabled={!overdue.length}>
              <CalendarCheck size={18} aria-hidden="true" />
              {overdue.length > 0 ? t('Перенести просроченные на сегодня ({n})', { n: overdue.length }) : t('Перенесено на сегодня: {n}', { n: moved ?? 0 })}
            </button>
          ) : null}
          <button type="button" className="btn btn-primary btn-block wb-btn" data-role="primary" onClick={startHabit}>
            <Sprout size={18} aria-hidden="true" /> {t('Начать с одной привычки')}
          </button>
        </div>
      }
    >
      <ul className="wn-items wb-items">
        <li>
          <span className="wn-ico" aria-hidden="true">
            <Flame size={18} />
          </span>
          <span>
            <b>{lv ? t('Уровень {level} «{title}» на месте', { level: lv.level, title: lv.title }) : t('Уровень и награды на месте')}</b>
            <small>
              {best >= 2
                ? t('Рекорд серии — {n} {days}. Опыт и достижения никуда не делись.', { n: best, days: tn(best, 'день', 'дня', 'дней') })
                : t('Опыт, достижения и рекорды сохранены — продолжим с того же места.')}
            </small>
          </span>
        </li>
      </ul>
    </Sheet>
  );
}
