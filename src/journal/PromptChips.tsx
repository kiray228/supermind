/**
 * Подсказки под полем дневника: пара вопросов на эту часть дня и «🙏 3 благодарности».
 * Нажатие добавляет вопрос в текст; тот, что уже в тексте, не показывается.
 */
import { t } from '../i18n/index';
import { hapticSelection } from '../ui/haptics';
import { gratitudeTitle, insertGratitude, insertPrompt, partOfDay, promptChips, type Inserted } from './prompts';
import './journal.css';

/** не отнимать фокус у поля: на телефоне клавиатура не закрывается */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

/** text — текст дня сейчас; onInsert получает новый текст и место курсора (поле ставит их и берёт фокус) */
export function PromptChips({ date, text, onInsert }: { date: string; text: string; onInsert: (r: Inserted) => void }) {
  const questions = promptChips(partOfDay(), date, text, 2);
  const gratitude = !text.includes(gratitudeTitle());
  if (!questions.length && !gratitude) return null;
  const pick = (r: Inserted) => {
    hapticSelection();
    onInsert(r);
  };
  return (
    <div className="jr-chips" role="group" aria-label={t('Вопросы для дневника')}>
      {questions.map((q) => (
        <button key={q} type="button" className="jr-chip" onMouseDown={keepFocus} onClick={() => pick(insertPrompt(text, q))}>
          {q}
        </button>
      ))}
      {gratitude && (
        <button type="button" className="jr-chip" onMouseDown={keepFocus} onClick={() => pick(insertGratitude(text))}>
          {t('🙏 3 благодарности')}
        </button>
      )}
    </div>
  );
}
