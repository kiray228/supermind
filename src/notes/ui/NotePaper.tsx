/** Заметка только для чтения: просмотр прошлой версии и лист для печати (PDF) */
import { t } from '../../i18n/index';
import { type Block, bulletGlyph, fmtDuration, listLabel, listLevels, listNumbers } from '../model';
import { renderInline } from '../inline';
import './paper.css';

export function NotePaper({ title, blocks, mark }: { title: string; blocks: Block[]; mark?: (b: Block) => string }) {
  const levels = listLevels(blocks);
  const nums = listNumbers(blocks, levels);
  return (
    <article className="np">
      {title.trim() && <h1 className="np-title">{title}</h1>}
      {blocks.map((b, i) => {
        const cls = `np-b np-${b.type}${b.checked ? ' done' : ''} ${mark?.(b) ?? ''}`;
        if (b.type === 'divider') return <hr key={b.id} className={cls} />;
        if (b.type === 'image')
          return (
            <figure key={b.id} className={cls}>
              {b.src ? <img src={b.src} alt={b.caption ?? ''} /> : <span className="np-lost">{t('Фото не сохранилось')}</span>}
              {b.caption && <figcaption>{b.caption}</figcaption>}
            </figure>
          );
        if (b.type === 'audio')
          return (
            <div key={b.id} className={cls}>
              <b>🎤 {t('Голосовая запись')}</b> {!!b.duration && fmtDuration(b.duration)}
              {b.transcript?.trim() && <div>{b.transcript.trim()}</div>}
            </div>
          );
        const sign = b.type === 'bullet' ? bulletGlyph(levels[i]) : b.type === 'number' ? listLabel(nums[i], levels[i]) : b.type === 'todo' ? (b.checked ? '☑' : '☐') : b.type === 'callout' ? '💡' : '';
        return (
          <div key={b.id} className={cls} style={levels[i] ? { marginInlineStart: levels[i] * 24 } : undefined}>
            {sign && <span className="np-sign">{sign}</span>}
            <span className="np-text">{b.type === 'code' ? b.text : renderInline(b.text ?? '')}</span>
          </div>
        );
      })}
    </article>
  );
}
