/** Запуск песочницы набора вместо приложения (только DEV, см. main.tsx) */
import { StrictMode, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import KitDemo from './KitDemo';

export function mountKitDemo() {
  document.title = 'Набор SuperMind';
  createRoot(document.getElementById('root')!).render(createElement(StrictMode, null, createElement(KitDemo)));
}
