// Ссылка-приглашение в общий список и семейный бюджет: адрес, разбор, не путается со ссылкой на карту
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteTokenOf, inviteUrl, mapTokenOf, parseInviteToken, parseShareToken, shareUrl } from '../src/share/link.ts';

const T = 'AbC_def-1234567890xyz9';

test('приглашение: своя страница сайта, код — после #', () => {
  assert.equal(inviteUrl(T), `https://supermind.kz/join/#${T}`);
  assert.equal(inviteTokenOf(inviteUrl(T)), T);
});

test('приглашение открывается из всех видов ссылок', () => {
  assert.equal(parseInviteToken(`#join=${T}`), T);
  assert.equal(inviteTokenOf(`https://supermind.kz/app/#join=${T}`), T);
  assert.equal(inviteTokenOf(`supermind://join?join=${T}`), T);
  assert.equal(parseInviteToken(`Приглашаю в общий список «Покупки» https://supermind.kz/join/#${T}`), T);
});

test('чужие адреса и обрезанный код — не приглашение', () => {
  assert.equal(inviteTokenOf(`https://example.com/join/#${T}`), null);
  assert.equal(inviteTokenOf(`supermind://map?join=${T}`), null);
  assert.equal(parseInviteToken('#join=abc'), null);
  assert.equal(parseInviteToken(T), null);
  assert.equal(parseInviteToken(''), null);
});

test('карта и приглашение не путаются', () => {
  assert.equal(parseInviteToken(shareUrl(T)), null);
  assert.equal(mapTokenOf(shareUrl(T)), T);
  assert.equal(mapTokenOf(inviteUrl(T)), null);
  assert.equal(parseShareToken(inviteUrl(T)), null);
});
