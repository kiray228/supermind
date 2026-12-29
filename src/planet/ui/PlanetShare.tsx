/** «Поделиться» планетой: видно ровно ту картинку, которая уйдёт. Сторис или квадрат */
import { useEffect, useRef, useState } from 'react';
import { CircleNotch } from '@phosphor-icons/react';
import { t } from '../../i18n/index';
import { toast } from '../../store/appStore';
import { Segmented } from '../../ui/kit/Segmented';
import { Sheet } from '../../ui/sheet/Sheet';
import type { Globe } from '../globe';
import type { ShareFormat } from '../shareImage';
import type { PlanetView } from '../store';

export function PlanetShare({ v, onClose }: { v: PlanetView; onClose: () => void }) {
  const [format, setFormat] = useState<ShareFormat>('story');
  const [pics, setPics] = useState<Partial<Record<ShareFormat, { blob: Blob; url: string }>>>({});
  const [busy, setBusy] = useState(false);
  // планета на картинке — та, с которой открыли окно
  const [view] = useState(v);
  const globe = useRef<Promise<Globe | null> | null>(null);
  const alive = useRef(true);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    alive.current = true;
    const list = urls.current;
    return () => {
      alive.current = false;
      void globe.current?.then((g) => g?.destroy());
      globe.current = null;
      list.splice(0).forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const have = !!pics[format];
  useEffect(() => {
    if (have) return;
    let off = false;
    void (async () => {
      try {
        const m = await import('../shareImage');
        if (off) return;
        globe.current ??= m.shareGlobe(view, () => alive.current);
        const g = await globe.current;
        if (!g || off) return;
        const blob = await m.renderShare(g, view, format);
        if (off) return;
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        setPics((p) => ({ ...p, [format]: { blob, url } }));
      } catch {
        if (!off) toast(t('Не удалось создать изображение'));
      }
    })();
    return () => {
      off = true;
    };
  }, [format, have, view]);

  const pic = pics[format];
  const send = async () => {
    if (!pic) return;
    setBusy(true);
    try {
      const { downloadBlob } = await import('../../io/download');
      await downloadBlob(pic.blob, `supermind-planet-${format}.png`);
    } catch {
      toast(t('Не удалось создать изображение'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('Поделиться планетой')} width={460} onClose={onClose} primary={{ label: t('Поделиться'), onClick: () => void send(), busy: busy || !pic }}>
      <div className="px-body">
        <Segmented<ShareFormat>
          label={t('Вид картинки')}
          value={format}
          onChange={setFormat}
          options={[
            { value: 'story', label: t('Сторис') },
            { value: 'square', label: t('Квадрат') },
          ]}
        />
        <div className={`px-pic${format === 'square' ? ' is-square' : ''}`} aria-busy={!pic}>
          {pic ? <img src={pic.url} alt={t('Ваша планета {name}, день {n}', { name: view.name, n: view.day })} /> : <CircleNotch size={26} className="spin" aria-label={t('Рисуем картинку')} />}
        </div>
      </div>
    </Sheet>
  );
}
