/**
 * Табло быстрого ввода: поле 1–4 строки (на низком экране 1–3; 21/28/600, дальше — прокрутка). Распознанные слова подчёркнуты рисками:
 * слой с тем же текстом лежит под прозрачным полем и прокручивается вместе с ним.
 */
import { useLayoutEffect, useMemo, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import type { ParsedPart } from '../../parse';
import { kbState } from '../../../ui/kit/dock/kbMemory';

/** 4 строки по 28 + отступы 8; на низком экране (≤ 700 вместе с клавиатурой, 360×640) — 3 строки, дальше прокрутка */
const maxH = () => (innerHeight + kbState().shrink <= 700 ? 92 : 128);

/** Текст кусками: распознанное — отдельно */
function pieces(text: string, parts: readonly ParsedPart[]) {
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

export function QuickText({
  value,
  parts,
  label,
  placeholder,
  hidden,
  inputRef,
  onChange,
  onKeyDown,
  onTap,
  onPaste,
}: {
  value: string;
  parts: readonly ParsedPart[];
  label: string;
  placeholder: string;
  /** окно закрыто: поле есть (ради фокуса на iPhone), но Tab к нему не ходит */
  hidden?: boolean;
  /** поле появилось/ушло (фокус из касаний вне табло) */
  inputRef(el: HTMLTextAreaElement | null): void;
  onChange(v: string): void;
  onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void;
  /** касание текста — назад к клавиатуре: фокус и «клавиатура вот-вот» сразу, в pointerdown, иначе поле сожмётся под пальцем */
  onTap(): void;
  onPaste?(e: ClipboardEvent<HTMLTextAreaElement>): void;
}) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const segs = useMemo(() => pieces(value, parts), [value, parts]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, maxH())}px`;
    if (layer.current) layer.current.scrollTop = el.scrollTop;
  }, [value]);

  const setRef = (el: HTMLTextAreaElement | null) => {
    box.current = el;
    inputRef(el);
  };

  return (
    <div className="kt-qa-text">
      <div ref={layer} className="kt-qa-mirror" aria-hidden="true">
        {segs.map((p, i) => (p.hit ? <mark key={i}>{p.s}</mark> : <span key={i}>{p.s}</span>))}
        {'​'}
      </div>
      <textarea
        ref={setRef}
        className="kt-qa-input"
        rows={1}
        value={value}
        tabIndex={hidden ? -1 : undefined}
        placeholder={placeholder}
        aria-label={label}
        enterKeyHint="send"
        autoComplete="off"
        spellCheck
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onScroll={(e) => layer.current && (layer.current.scrollTop = e.currentTarget.scrollTop)}
        onPointerDown={onTap}
      />
    </div>
  );
}
