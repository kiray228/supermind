/** «Свой цвет» вместо системного выбора цвета: сетка 8 оттенков × 5 светлот + серые (кружки ≥ 40) и поле для #hex */
import { useMemo, useState, type CSSProperties } from 'react';
import { Check } from '@phosphor-icons/react';
import { Sheet } from '../ui/sheet/Sheet';
import { Field } from '../ui/kit/Field';
import { t } from '../i18n/index';

const HUES = [0, 28, 48, 130, 175, 212, 262, 322];
const ROWS: [number, number][] = [
  [90, 82],
  [85, 68],
  [80, 54],
  [70, 42],
  [65, 30],
];

/** HSL → #rrggbb */
function hslHex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const GRAYS = ['#ffffff', '#e5e7eb', '#c4c8cf', '#9ca3af', '#6b7280', '#4b5563', '#374151', '#111827'];
const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
const norm = (v: string) => {
  const m = HEX.exec(v.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  return `#${h.toLowerCase()}`;
};

export function ColorSheet({ value, onPick, onClose }: { value?: string; onPick(c: string): void; onClose(): void }) {
  const [hex, setHex] = useState(value && value.startsWith('#') ? value : '');
  const colors = useMemo(() => [...ROWS.flatMap(([s, l]) => HUES.map((h) => hslHex(h, s, l))), ...GRAYS], []);
  const typed = norm(hex);
  const pick = (c: string) => {
    onPick(c);
    onClose();
  };
  return (
    <Sheet
      title={t('Свой цвет')}
      onClose={onClose}
      width={520}
      className="ed-color"
      primary={{ label: t('Готово'), onClick: () => typed && pick(typed), disabled: !typed }}
    >
      <div className="ed-color-grid" role="radiogroup" aria-label={t('Свой цвет')}>
        {colors.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={typed === c} aria-label={c} className="ed-color-dot" style={{ '--c': c } as CSSProperties} onClick={() => pick(c)}>
            {typed === c && <Check size={18} weight="bold" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="ed-color-hex">
        <span className="ed-color-prev" style={{ background: typed ?? 'transparent' }} aria-hidden="true" />
        <Field label={t('Код цвета')} value={hex} onChange={setHex} placeholder="#FF4A2B" error={hex && !typed ? t('Например, #FF4A2B') : undefined} autoComplete="off" spellCheck={false} />
      </div>
    </Sheet>
  );
}
