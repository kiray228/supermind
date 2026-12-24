/**
 * Место для письма (пожелание №13): свёрнутые колонки заметок и тетради — запоминаются на этом устройстве —
 * и режим «весь экран» для листа (только на время работы: при следующем запуске заметки открываются как обычно).
 */
import { create } from 'zustand';

export interface NotesCols {
  /** список папок слева скрыт (компьютер и планшет) */
  folders: boolean;
  /** вкладки разделов тетради скрыты — раздел выбирается из меню над страницами */
  sections: boolean;
  /** список страниц тетради свёрнут в узкую полоску */
  pages: boolean;
}

interface LayoutState extends NotesCols {
  /** «весь экран»: виден только лист */
  zen: boolean;
  /** панель оформления видна и в режиме «весь экран» (компьютер и планшет) */
  zenTools: boolean;
}

const COLS_KEY = 'sm-notes-cols';
const TOOLS_KEY = 'sm-notes-zen-tools';

function readCols(): NotesCols {
  try {
    const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? '{}') as Partial<NotesCols>;
    return { folders: v.folders === true, sections: v.sections === true, pages: v.pages === true };
  } catch {
    return { folders: false, sections: false, pages: false };
  }
}

function readTools(): boolean {
  try {
    return localStorage.getItem(TOOLS_KEY) === '1';
  } catch {
    return false;
  }
}

function save(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* хранилище недоступно */
  }
}

export const useNotesLayout = create<LayoutState>(() => ({ ...readCols(), zen: false, zenTools: readTools() }));

/** Свернуть или развернуть колонку; on не задан — переключить */
export function setCol(k: keyof NotesCols, on?: boolean) {
  const s = useNotesLayout.getState();
  const next = { folders: s.folders, sections: s.sections, pages: s.pages, [k]: on ?? !s[k] };
  useNotesLayout.setState(next);
  save(COLS_KEY, JSON.stringify(next));
}

/** Режим «весь экран» для листа; on не задан — переключить */
export function setZen(on?: boolean) {
  const zen = on ?? !useNotesLayout.getState().zen;
  if (zen !== useNotesLayout.getState().zen) useNotesLayout.setState({ zen });
}

export function toggleZenTools() {
  const zenTools = !useNotesLayout.getState().zenTools;
  useNotesLayout.setState({ zenTools });
  save(TOOLS_KEY, zenTools ? '1' : '0');
}
