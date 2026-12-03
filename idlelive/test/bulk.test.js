import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBulk, kindOf, offerKey } from '../src/bulk.js';

const reward = (id, title, cost, extra = {}) => ({ id, title, prompt: '', cost, paused: false, inStock: true, subOnly: false, inputRequired: false, cooldownUntil: null, ...extra });
const acc = (platform, key, balances) => ({ platform, key, login: key, balances });
const summary = (items) => items.map((o) => `${o.key}@${o.channel}:${o.rewardId}`);

test('kindOf: cada bônus pelo título', () => {
  assert.equal(kindOf(reward('1', 'Pokeidle XP Boost', 1)), 'xp');
  assert.equal(kindOf(reward('2', 'Capture Boost', 1)), 'capture');
  assert.equal(kindOf(reward('3', 'Shiny Lure', 1)), 'lure');
  assert.equal(kindOf(reward('4', 'Hidratar', 1)), null);
});

test('planBulk: mais barato primeiro e espalha entre as contas com mais saldo sobrando', () => {
  const shops = [
    { platform: 'twitch', channel: 'a', rewards: [reward('xa', 'XP Boost', 1000)] },
    { platform: 'twitch', channel: 'b', rewards: [reward('xb', 'XP Boost', 500)] },
  ];
  const accounts = [acc('twitch', 'um', { a: 5000, b: 600 }), acc('twitch', 'dois', { a: 0, b: 1200 })];
  const { items, missing } = planBulk({ want: { xp: 4 }, shops, accounts });
  // 500 em b primeiro: dois sobra mais (1200→700→200), depois um (600→100); o quarto vai para o de 1000 em a.
  assert.deepEqual(summary(items), ['dois@b:xb', 'dois@b:xb', 'um@b:xb', 'um@a:xa']);
  assert.deepEqual(missing, {});
});

test('planBulk: diz quanto faltou quando o saldo não paga', () => {
  const shops = [{ platform: 'kick', channel: 'k', rewards: [reward('s', 'Shiny Lure', 1000)] }];
  const { items, missing } = planBulk({ want: { lure: 3, capture: 2 }, shops, accounts: [acc('kick', '7', { k: 2500 })] });
  assert.equal(items.length, 2);
  assert.deepEqual(missing, { lure: 1, capture: 2 });
});

test('planBulk: ignora as indisponíveis, as de outros jogos e as que já falharam', () => {
  const shops = [{ platform: 'twitch', channel: 'a', rewards: [
    reward('p', 'XP Boost', 10, { paused: true }),
    reward('t', 'XP Boost', 10, { inputRequired: true }),
    reward('s', 'XP Boost', 10, { subOnly: true }),
    reward('c', 'XP Boost', 10, { cooldownUntil: new Date(Date.now() + 60000).toISOString() }),
    reward('l', 'XP no LoL Idle', 10),
    reward('ok', 'XP Boost', 50),
    reward('ok2', 'XP Boost 2', 60),
  ] }];
  const accounts = [acc('twitch', 'um', { a: 1000 })];
  assert.deepEqual(summary(planBulk({ want: { xp: 1 }, shops, accounts }).items), ['um@a:ok']);
  const exclude = [offerKey({ platform: 'twitch', key: 'um', channel: 'a', rewardId: 'ok' })];
  assert.deepEqual(summary(planBulk({ want: { xp: 1 }, shops, accounts, exclude }).items), ['um@a:ok2']);
});

test('planBulk: conta de uma plataforma não usa loja da outra, saldo desconhecido não conta e o máximo é 50', () => {
  const shops = [{ platform: 'kick', channel: 'a', rewards: [reward('x', 'XP Boost', 1)] }];
  assert.equal(planBulk({ want: { xp: 1 }, shops, accounts: [acc('twitch', 'um', { a: 100 })] }).items.length, 0);
  assert.equal(planBulk({ want: { xp: 1 }, shops, accounts: [acc('kick', '1', { a: null })] }).items.length, 0);
  assert.equal(planBulk({ want: { xp: 999 }, shops, accounts: [acc('kick', '1', { a: 10000 })] }).items.length, 50);
});
