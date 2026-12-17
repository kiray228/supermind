/**
 * Открыть «Ассистент» с заготовкой в поле ввода — например, из формы «Задать вопрос», куда написали просьбу к ИИ
 * («распиши цели на год»). Текст сам не отправляется: человек видит его в поле и отправляет или правит.
 */
import { create } from 'zustand';
import { useApp } from '../store/appStore';

export const useAssistantDraft = create<{ text: string }>(() => ({ text: '' }));

export function openAssistant(text = '') {
  useAssistantDraft.setState({ text: text.trim().slice(0, 4000) });
  useApp.getState().go('assistant');
}

/** Забрать заготовку один раз: поле ассистента её показало, при следующем открытии её уже нет */
export function takeAssistantDraft(): string {
  const { text } = useAssistantDraft.getState();
  if (text) useAssistantDraft.setState({ text: '' });
  return text;
}
