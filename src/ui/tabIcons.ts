/** Значки вкладок нижней панели: у блоков — свои (солнце, граф), у остальных — значок раздела */
import { DotsThreeCircle, Graph, SunHorizon, type Icon } from '@phosphor-icons/react';
import type { PhoneTab } from '../store/phoneNav';
import { SECTION_ICONS, type SectionId } from './sections';

const TAB_ICON: Partial<Record<PhoneTab, Icon>> = { today: SunHorizon, home: Graph, more: DotsThreeCircle };
export const tabIcon = (id: PhoneTab): Icon => TAB_ICON[id] ?? SECTION_ICONS[id as SectionId];
