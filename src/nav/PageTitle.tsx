/** Заголовок раздела; внутри страницы — с «‹»: нажатие возвращает на уровень выше (как «Назад» на Android) */
import { CaretLeft } from '../ui/dirIcons';
import { t } from '../i18n/index';

export function PageTitle({ title, onBack, backTo }: { title: string; onBack?: () => void; backTo?: string }) {
  if (!onBack) return <h1>{title}</h1>;
  return (
    <button className="tk-title-btn" onClick={onBack} aria-label={t('{name}: назад, {to}', { name: title, to: backTo ?? '' })}>
      <CaretLeft size={22} weight="bold" className="tk-title-back" aria-hidden="true" />
      <h1 className="ellipsis">{title}</h1>
    </button>
  );
}
