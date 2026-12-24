/**
 * Название карты и её центральная тема. Новую карту человек называет один раз: пока у названия нет своего
 * текста (заготовка или то же, что в центре), оно повторяет центральную тему; название, набранное вверху,
 * заполняет пустую центральную. Дальше они живут отдельно.
 */
import type { ID, MindDoc, Sheet } from '../types';
import { findInSheet, newTopic } from '../utils/tree';
import { t } from '../i18n/index';

export const BLANK_TITLE = t('Новая карта');
export const BLANK_ROOT = t('Центральная тема');

const MAX = 80;
/** Одна строка для названия: первая непустая, не длиннее 80 знаков */
export function titleOf(text: string): string {
  const line = text.split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  return line.length > MAX ? line.slice(0, MAX - 1).trimEnd() + '…' : line;
}

/** Записать текст темы; у первого листа вместе с центральной темой — и название карты */
export function writeText(d: MindDoc, sheet: Sheet, id: ID, text: string): void {
  const topic = findInSheet(sheet, id)?.topic;
  if (!topic) return;
  const was = topic.text;
  topic.text = text;
  if (topic !== d.sheets[0]?.root) return;
  const next = titleOf(text);
  if (next && next !== BLANK_ROOT && (d.title === BLANK_TITLE || !d.title || d.title === titleOf(was))) d.title = next;
}

/** Назвать карту; центральную тему, в которой ещё ничего не написали, — так же */
export function retitle(d: MindDoc, title: string): void {
  d.title = title;
  const root = d.sheets[0]?.root;
  if (root && (root.text === BLANK_ROOT || !root.text.trim())) root.text = title;
}

/** Карта, в которой ещё ничего нет: одна центральная тема-заготовка */
export function isBlankMap(d: MindDoc): boolean {
  const s = d.sheets[0];
  if (d.sheets.length !== 1 || d.title !== BLANK_TITLE) return false;
  const plain = Object.keys(newTopic());
  return s.root.text === BLANK_ROOT && !s.root.children.length && !s.floating.length && Object.keys(s.root).every((k) => plain.includes(k));
}
