/** Вкладка раздела «Фокус»: помнится на устройстве; полноэкранный режим может открыть нужную («В галактику») */
import { create } from 'zustand';

export type FocusTab = 'pomo' | 'galaxy' | 'stats' | 'countdown';
const KEY = 'sm-focus-tab';
const TABS: FocusTab[] = ['pomo', 'galaxy', 'stats', 'countdown'];

function read(): FocusTab {
  try {
    return TABS.find((x) => x === localStorage.getItem(KEY)) ?? 'pomo';
  } catch {
    return 'pomo';
  }
}

export const useFocusTab = create<{ tab: FocusTab }>(() => ({ tab: read() }));

export function setFocusTab(tab: FocusTab) {
  useFocusTab.setState({ tab });
  try {
    localStorage.setItem(KEY, tab);
  } catch {
    /* без сохранения */
  }
}
