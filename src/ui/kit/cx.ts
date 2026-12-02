/** Классы через пробел: ложные пропускаются */
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');
