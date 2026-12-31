import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBulk, kindOf, offerKey, hoursOf, bulkChannels } from '../src/bulk.js';

const reward = (id, title, cost, extra = {}) => ({ id, title, prompt: 'Bônus no PokeIdle', cost, paused: false, inStock: true, subOnly: false, inputRequired: false, cooldownUntil: null, ...extra });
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
    reward('l', 'XP no LoL Idle', 10, { prompt: '' }),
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

test('hoursOf: horas do pacote pelo título, sem horas é o de 1h', () => {
  assert.equal(hoursOf(reward('1', 'Bônus +15% XP PokeIdle', 1)), 1);
  assert.equal(hoursOf(reward('2', 'Bônus +15% XP PokeIdle (3h)', 1)), 3);
  assert.equal(hoursOf(reward('3', 'Bônus de +15% Capture Boost (5h)', 1)), 5);
  assert.equal(hoursOf(reward('4', 'Bônus de +15% Shiny Boost (10h)', 1)), 10);
  assert.equal(hoursOf(reward('5', 'XP Boost 2', 1)), 1);
});

test('planBulk: usa só o pacote escolhido (1h quando não diz)', () => {
  const shops = [{ platform: 'kick', channel: 'k', rewards: [
    reward('x1', 'Bônus +15% XP PokeIdle', 200),
    reward('x3', 'Bônus +15% XP PokeIdle (3h)', 600),
    reward('x10', 'Bônus +15% XP PokeIdle (10h)', 2000),
    reward('s10', 'Bônus de +15% Shiny Boost (10h)', 10000),
  ] }];
  const accounts = [acc('kick', '1', { k: 5000 })];
  assert.deepEqual(summary(planBulk({ want: { xp: 2 }, shops, accounts }).items), ['1@k:x1', '1@k:x1']);
  assert.deepEqual(summary(planBulk({ want: { xp: 2 }, hours: 3, shops, accounts }).items), ['1@k:x3', '1@k:x3']);
  const ten = planBulk({ want: { xp: 3, lure: 1 }, hours: 10, shops, accounts });
  assert.deepEqual(summary(ten.items), ['1@k:x10', '1@k:x10']);
  assert.equal(ten.items[0].hours, 10);
  assert.deepEqual(ten.missing, { xp: 1, lure: 1 });
  // Sem esse pacote nas lojas, falta tudo; pacote que não existe vira o de 1h.
  assert.deepEqual(planBulk({ want: { xp: 1 }, hours: 5, shops, accounts }).missing, { xp: 1 });
  assert.deepEqual(summary(planBulk({ want: { xp: 1 }, hours: 7, shops, accounts }).items), ['1@k:x1']);
});

test('planBulk: só recompensas que citam o jogo (o canal vende bônus de vários jogos)', () => {
  const shops = [{ platform: 'kick', channel: 'k', rewards: [
    reward('tft', 'TFT Idle: +15% XP (1h)', 150, { prompt: '+15% de XP no TFT Idle' }),
    reward('poke', 'Bônus +15% XP PokeIdle', 200, { prompt: '1 hora de XP no PokeIdle' }),
  ] }];
  assert.deepEqual(summary(planBulk({ want: { xp: 1 }, shops, accounts: [acc('kick', '1', { k: 1000 })] }).items), ['1@k:poke']);
});

test('planBulk: bônus e pacotes de cada jogo', () => {
  const r = (id, title, cost) => reward(id, title, cost, { prompt: '' });
  const shops = [{ platform: 'opkick', channel: 'k', rewards: [
    r('opx', 'One Idle Piece: XP +15% (1 h)', 400), r('ops3', 'One Idle Piece: Selagem +15% (3 h)', 1200),
    r('opq', 'One Idle Piece: Saque +15% (1 h)', 400), r('nx', 'Naruto Idle: +10% de XP por 5 h', 150),
    r('dx', 'DigiIdle: +15% XP (1h)', 200), r('du', 'DigiIdle: +15% UX Lure (5h)', 5000),
    r('lx', '+10% XP no LoL Idle (1h)', 300), r('lm', 'Moldura exclusiva no LoL Idle', 10),
  ] }];
  const accounts = [acc('opkick', '1', { k: 100000 })];
  const plan = (game, want, hours) => summary(planBulk({ game, want, hours, shops, accounts }).items);
  assert.deepEqual(plan('onepieceidle', { xp: 1, loot: 1, seal: 1 }, 1), ['1@k:opx', '1@k:opq']);
  assert.deepEqual(plan('onepieceidle', { seal: 1 }, 3), ['1@k:ops3']);
  assert.deepEqual(plan('digiidle', { xp: 1, lure: 1 }, 1), ['1@k:dx']);
  assert.deepEqual(plan('digiidle', { lure: 1 }, 5), ['1@k:du']);
  assert.deepEqual(plan('lolidle', { xp: 2, capture: 1 }, 1), ['1@k:lx', '1@k:lx']);
  assert.deepEqual(plan('outro', { xp: 1 }, 1), []);
  assert.equal(kindOf({ title: 'One Idle Piece: Selagem +15% (1 h)' }, 'onepieceidle'), 'seal');
});

test('planBulk: CraftIdle e NarutoIdle num canal que vende os dois (e outros jogos)', () => {
  const r = (id, title, cost) => reward(id, title, cost, { prompt: '' });
  const shops = [{ platform: 'k', channel: 'sage', rewards: [
    r('cx', 'CraftIdle: +10% XP (1 h)', 300), r('cm', 'CraftIdle: +10% Mineração (1 h)', 300), r('cd', 'CraftIdle: +5% Drop (1 h)', 300),
    r('nx', 'Naruto Idle: +10% de XP por 5 h', 150), r('ns', 'Naruto Idle: +10% de Selamento por 5 h', 250),
    r('na', 'Naruto Idle: +10% de Desperto por 5 h', 500), r('lx', '+10% XP no LoL Idle (1h)', 100),
  ] }];
  const accounts = [acc('k', '1', { sage: 100000 })];
  const plan = (game, want, hours) => summary(planBulk({ game, want, hours, shops, accounts }).items);
  assert.deepEqual(plan('craftidle', { xp: 1, mining: 1, drop: 1 }, 1), ['1@sage:cx', '1@sage:cm', '1@sage:cd']);
  assert.deepEqual(plan('narutoidle', { xp: 1, seal: 1, awaken: 1 }, 5), ['1@sage:nx', '1@sage:ns', '1@sage:na']);
  // O XP de 5h do NarutoIdle não entra no pacote de 1h, nem o XP do LoL Idle no do CraftIdle.
  assert.deepEqual(planBulk({ game: 'narutoidle', want: { xp: 1 }, hours: 1, shops, accounts }).missing, { xp: 1 });
});

test('planBulk: cada bônus com o seu pacote', () => {
  const shops = [{ platform: 'kick', channel: 'k', rewards: [
    reward('x1', 'Bônus +15% XP PokeIdle', 200), reward('x10', 'Bônus +15% XP PokeIdle (10h)', 2000),
    reward('s1', 'Bônus de +15% Shiny Boost', 1000), reward('s10', 'Bônus de +15% Shiny Boost (10h)', 10000),
  ] }];
  const accounts = [acc('kick', '1', { k: 50000 })];
  const { items, missing } = planBulk({ want: { xp: 2, lure: 1, capture: 1 }, hours: { xp: 10, lure: 1, capture: 3 }, shops, accounts });
  assert.deepEqual(summary(items), ['1@k:x10', '1@k:x10', '1@k:s1']);
  assert.deepEqual(items.map((o) => o.hours), [10, 10, 1]);
  assert.deepEqual(missing, { capture: 1 });
  // Bônus sem pacote na lista fica com o de 1h.
  assert.deepEqual(summary(planBulk({ want: { lure: 1 }, hours: { xp: 10 }, shops, accounts }).items), ['1@k:s1']);
});

test('bulkChannels: só lives no ar, ou também offline com saldo quando o lote aceita', () => {
  const list = ['clovao', 'dersin', 'vazio', 'cogu'];
  const isLive = (c) => c === 'clovao' || c === 'cogu';
  const balanceOf = (c) => ({ clovao: 4640, dersin: 2550, vazio: 0, cogu: 0 })[c];
  assert.deepEqual(bulkChannels(list, { isLive, balanceOf }), ['clovao', 'cogu']);
  assert.deepEqual(bulkChannels(list, { isLive, balanceOf, offline: true }), ['clovao', 'dersin', 'cogu']);
});
