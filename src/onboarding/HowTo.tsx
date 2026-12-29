/** Окно «Как пользоваться»: восемь карточек, каждая открывает то, о чём говорит */
import { MagnifyingGlass, Microphone, SlidersHorizontal, type Icon } from '@phosphor-icons/react';
import { t } from '../i18n/index';
import { useWide } from '../nav/useWide';
import { IconTile, type Tone } from '../ui/icons';
import { Sheet } from '../ui/sheet/Sheet';
import { TabsEditor } from '../ui/TabsEditor';
import { HOW_TIPS, useHowTo, type HowTip } from './howTips';
import './howto.css';

const ICONS: Record<string, [Icon, Tone]> = { voice: [Microphone, 'accent'], panel: [SlidersHorizontal, 'gray'], search: [MagnifyingGlass, 'blue'] };

/** onAsk — «не нашли ответ»: задать вопрос поддержке */
export function HowToHost({ onAsk }: { onAsk: () => void }) {
  const open = useHowTo((s) => s.open);
  const panel = useHowTo((s) => s.panel);
  const wide = useWide();
  if (panel) return <TabsEditor onClose={() => useHowTo.setState({ panel: false })} />;
  if (!open) return null;
  const close = () => useHowTo.setState({ open: false });
  const leave = (run: () => void) => {
    close();
    run();
  };
  return (
    <Sheet title={t('Как пользоваться')} onClose={close} width={680} size="tall" secondary={{ label: t('Задать вопрос'), onClick: () => leave(onAsk) }} primary={{ label: t('Готово'), onClick: close }}>
      <ul className="hw-list">
        {HOW_TIPS.filter((x) => !x.only || x.only === (wide ? 'wide' : 'phone')).map((x) => (
          <li key={x.id + x.only}>
            <button className="hw-card" onClick={() => leave(x.run)}>
              <TipIcon tip={x} />
              <span className="hw-x">
                <b>{x.want}</b>
                <span>{x.how}</span>
                <i>{t('Попробовать')}</i>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function TipIcon({ tip }: { tip: HowTip }) {
  const own = ICONS[tip.id];
  return own ? <IconTile icon={own[0]} tone={own[1]} size="md" /> : <IconTile section={tip.section} size="md" />;
}
