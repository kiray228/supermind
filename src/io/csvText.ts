/** Ячейки CSV для Excel: разделитель «;» */
export const csvCell = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** Текст, который Excel принял бы за формулу («=HYPERLINK(…)» из выписки банка), — с апострофом: покажется как текст */
export const safeText = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
