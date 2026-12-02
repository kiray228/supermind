import { createContext, useContext } from 'react';

export const SheetContext = createContext<{ close: () => void }>({ close: () => {} });

/** Закрыть окно из его глубины — с теми же проверками, что у крестика: useSheet().close() */
export const useSheet = () => useContext(SheetContext);
