import type { Icon } from '@phosphor-icons/react';

export interface NavTab<T extends string = string> {
  id: T;
  /** коротко: на телефоне под значком помещается около 10 букв */
  label: string;
  icon: Icon;
  /** только на телефоне: на компьютере то же самое уже видно в самом разделе */
  only?: 'phone';
}

export interface SectionNav<T extends string = string> {
  /** вкладки раздела, до четырёх (пять — только с самыми короткими подписями); нет — в панели только «Главная» и главное действие */
  tabs?: readonly NavTab<T>[];
  active?: T;
  onSelect?: (id: T) => void;
  /** открыта страница внутри вкладки (список задач, аналитика): нажатие на вкладку возвращает к её началу */
  deep?: boolean;
  /** главное действие раздела — круглая «+»; нет — на её месте микрофон */
  action?: { label: string; icon?: Icon; run: () => void };
  /** панель сейчас не нужна (открыт редактор, выбор нескольких строк) */
  hidden?: boolean;
}

/** То, что видят панели: без функций, чтобы сравнивать и не перерисовывать зря */
export interface NavSpec {
  tabs: readonly NavTab[];
  active?: string;
  deep: boolean;
  action?: { label: string; icon?: Icon };
  hidden: boolean;
}
